<?php

namespace App\Module\AiEmployee;

use App\Exceptions\ApiException;
use App\Models\AbstractModel;
use App\Models\AiEmployee;
use App\Models\AiMessage;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\WebSocketDialogMsgRead;
use App\Models\WebSocketDialogMsgTodo;
use App\Models\WebSocketDialogSession;
use App\Models\WebSocketDialogUser;
use App\Module\AiAgent\AgentClient;
use App\Module\AiAgent\AgentService;
use App\Module\Base;
use App\Tasks\PushTask;
use Carbon\Carbon;

/**
 * AI 助手浮窗：读写成员和 AI 助手私聊里的分段
 *
 * 浮窗的历史就是私聊的分段，两边看到的是同一批消息；浮窗自己记着正在看哪一段，
 * 不改私聊当前打开的分段（dialog.session_id）。
 */
class AssistantChat
{
    /** 打开浮窗时，最近这么久内有活动的分段直接续上，否则开新的 */
    private const RESUME_HOURS = 2;
    private const PAGE_SIZE = 50;

    /**
     * 私聊里的消息有变化：同步给发起人的浮窗（不是 AI 助手私聊时忽略）
     */
    public static function pushMessage(WebSocketDialogMsg $msg, int $userid): void
    {
        if ($userid <= 0 || $msg->dialog_type !== 'user' || !$msg->session_id) {
            return;
        }
        $assistant = EmployeeService::ensureAssistant();
        if (!$assistant || !WebSocketDialogUser::whereDialogId($msg->dialog_id)->whereUserid($assistant->userid)->exists()) {
            return;
        }
        $data = self::toClient($msg, intval($assistant->userid));
        if ($data === null) {
            return;
        }
        PushTask::push([
            'userid' => $userid,
            'msg' => [
                'type' => 'aiAssistant',
                'action' => 'chat',
                'data' => $data,
            ],
        ], false);
    }

    /**
     * 打开浮窗：最近 2 小时内有活动的分段，没有时 session 为 null（发送时新建）
     */
    public static function open(User $user): array
    {
        [$dialog, $bot] = self::context($user);
        $session = WebSocketDialogSession::whereDialogId($dialog->id)
            ->where('last_at', '>=', Carbon::now()->subHours(self::RESUME_HOURS))
            ->orderByDesc('last_at')
            ->orderByDesc('id')
            ->first();
        if (!$session) {
            return ['dialog_id' => $dialog->id, 'session' => null, 'messages' => [], 'has_more' => false, 'run' => null];
        }
        return self::page($session, intval($bot->userid), 0);
    }

    /**
     * 分段列表，按最近活动倒序；没说过话的空分段不列
     */
    public static function sessions(User $user, string $keyword): array
    {
        [$dialog] = self::context($user, false);
        $query = WebSocketDialogSession::whereDialogId($dialog->id)->whereNotNull('last_at');
        if ($keyword !== '') {
            $query->where('title', 'like', '%' . $keyword . '%');
        }
        $list = $query->orderByDesc('last_at')->orderByDesc('id')->paginate(Base::getPaginate(100, 30));
        $unread = WebSocketDialogSession::unreadCounts($dialog->id, intval($user->userid), $list->getCollection()->pluck('id')->all());
        $list->setCollection($list->getCollection()->map(fn(WebSocketDialogSession $session) => self::sessionClient($session, $unread[$session->id] ?? 0)));
        return $list->toArray();
    }

    /**
     * 分段里的消息，按时间正序；传 beforeId 向前翻页
     */
    public static function messages(User $user, int $sessionId, int $beforeId): array
    {
        [, $bot, $session] = self::ownSession($user, $sessionId);
        return self::page($session, intval($bot->userid), $beforeId);
    }

    /**
     * 浮窗看过分段：分段里给自己的消息记为已读，并同步各端的未读
     */
    public static function read(User $user, int $sessionId): void
    {
        [$dialog, , $session] = self::ownSession($user, $sessionId);
        WebSocketDialogMsgRead::whereDialogId($dialog->id)
            ->whereUserid($user->userid)
            ->whereNull('read_at')
            ->whereIn('msg_id', fn($query) => $query->select('id')->from((new WebSocketDialogMsg())->getTable())
                ->where('dialog_id', $dialog->id)->where('session_id', $session->id))
            ->chunkById(100, fn($list) => WebSocketDialogMsgRead::onlyMarkRead($list));
        self::pushUnread($dialog->id, intval($user->userid));
    }

    /**
     * 从浮窗发问：消息进私聊的分段，回复和私聊里发的一样由 AI 助手接
     *
     * @param array $params session_id（0 新建分段）、text、images（assistant/upload 的 path）、page_context、fd、locale
     * @return array{session: array, user_message: array, message: array, run: array|null}
     */
    public static function send(User $user, array $params): array
    {
        $text = trim((string)($params['text'] ?? ''));
        $images = AgentService::validImages(intval($user->userid), $params['images'] ?? []);
        if ($text === '' && !$images) {
            throw new ApiException('请输入内容');
        }
        if (mb_strlen($text) > 20000) {
            throw new ApiException('内容过长');
        }
        [$dialog, $bot, $employee] = self::context($user);
        EmployeeQuota::assertLeft($employee, $user, Usage::FLOATER);
        $sessionId = intval($params['session_id'] ?? 0);
        $session = $sessionId > 0
            ? self::ownSession($user, $sessionId)[2]
            : WebSocketDialogSession::createInstance(['dialog_id' => $dialog->id, 'title' => '']);
        $session->save();

        $html = EmployeeReply::textHtml($text);
        foreach ($images as $path) {
            $html .= '<p>' . self::imageToken($path) . '</p>';
        }
        $data = ['text' => $html, 'type' => '', 'origin' => 'float'];
        $pageContext = self::pageContext($params['page_context'] ?? null);
        if ($pageContext) {
            $data['page_context'] = $pageContext;
        }
        $result = WebSocketDialogMsg::sendMsg(null, $dialog->id, 'text', $data, $user->userid, true, false, null, null, $session->id);
        if (Base::isError($result)) {
            throw new ApiException($result['msg']);
        }
        /** @var WebSocketDialogMsg $ask */
        $ask = $result['data'];
        $reply = EmployeeReply::reply($ask, $dialog, $employee, $bot, $user, [
            'fd' => $params['fd'] ?? 0,
            'locale' => $params['locale'] ?? '',
        ]);
        return self::sent($session, $ask, $reply, intval($bot->userid));
    }

    /**
     * 重新生成分段最后一条回复；传 text 表示先改问题
     */
    public static function regenerate(User $user, int $replyId, ?string $text, array $params): array
    {
        [, $bot] = self::context($user);
        $reply = WebSocketDialogMsg::whereId($replyId)->first();
        if (!$reply) {
            throw new ApiException('消息不存在');
        }
        [, , $session] = self::ownSession($user, intval($reply->session_id));
        $result = EmployeeReply::regenerate($user, $replyId, $text, [
            'fd' => $params['fd'] ?? 0,
            'locale' => $params['locale'] ?? '',
        ]);
        return self::sent($session, $result['ask'], $result, intval($bot->userid));
    }

    /**
     * 删除分段（不传 sessionId 表示全部）：消息两端一起没了，生成中的回复一并停止
     */
    public static function delete(User $user, int $sessionId): void
    {
        [$dialog] = self::context($user, false);
        $sessions = $sessionId > 0
            ? collect([self::ownSession($user, $sessionId)[2]])
            : WebSocketDialogSession::whereDialogId($dialog->id)->get();
        foreach ($sessions as $session) {
            self::deleteSession($dialog, $session);
        }
        $dialog->refresh();
        if (!WebSocketDialogSession::whereId($dialog->session_id)->exists()) {
            // 私聊正打开的分段没了：换到最近的一段，一段都不剩就开一段空的
            $next = WebSocketDialogSession::whereDialogId($dialog->id)->orderByDesc('last_at')->orderByDesc('id')->first()
                ?: WebSocketDialogSession::createInstance(['dialog_id' => $dialog->id, 'title' => '']);
            $next->save();
            $dialog->session_id = $next->id;
            $dialog->save();
        }
        $lastMsg = WebSocketDialogUser::updateMsgLastAt($dialog->id);
        $userids = WebSocketDialogUser::whereDialogId($dialog->id)->pluck('userid')->all();
        PushTask::push(array_map(fn($userid) => [
            'userid' => $userid,
            'msg' => [
                'type' => 'dialog',
                'mode' => 'groupUpdate',
                'data' => [
                    'id' => $dialog->id,
                    'session_id' => $dialog->session_id,
                    'last_msg' => $lastMsg,
                    'last_at' => $lastMsg?->created_at?->toDateTimeString(),
                ] + WebSocketDialog::generateUnread($dialog->id, $userid),
            ],
        ], $userids), false);
        PushTask::push([
            'userid' => $user->userid,
            'msg' => ['type' => 'aiAssistant', 'action' => 'sessionDelete', 'data' => ['id' => $sessionId]],
        ], false);
    }

    /**
     * 👍 / 👎（传空串取消），仅发起人
     */
    public static function feedback(User $user, int $msgId, string $feedback, string $reason): array
    {
        if (!in_array($feedback, ['', 'like', 'dislike'], true)) {
            throw new ApiException('参数错误');
        }
        $msg = WebSocketDialogMsg::whereId($msgId)->first();
        $data = $msg ? Base::json2array($msg->getRawOriginal('msg')) : [];
        if (!is_array($data['ai'] ?? null)) {
            throw new ApiException('消息不存在');
        }
        if (intval($data['ai']['initiator'] ?? 0) !== intval($user->userid)) {
            throw new ApiException('仅发起人可以操作');
        }
        $data['ai']['feedback'] = $feedback;
        $data['ai']['feedback_reason'] = $feedback === 'dislike' ? mb_substr($reason, 0, 500) : '';
        $msg->updateInstance(['msg' => $data]);
        $msg->save();
        AgentService::pushBotMsg($msg, $data);
        $result = self::toClient($msg, intval($msg->userid));
        self::pushMessage($msg, intval($user->userid));
        return $result ?? [];
    }

    /**
     * AI 搜索「继续问」：把搜索的问答复制成一个新分段，原记录不变；图片不带
     */
    public static function fork(User $user, int $conversationId): array
    {
        [$dialog, $bot] = self::context($user);
        $source = AgentService::ownConversation(intval($user->userid), $conversationId);
        $messages = AiMessage::whereConversationId($source->id)->orderBy('id')->get()
            ->filter(fn(AiMessage $message) => $message->role === 'user' || $message->status === AiMessage::STATUS_DONE)->values();
        $session = AbstractModel::transaction(fn() => ConversationImport::import($source, $dialog, intval($bot->userid), [
            'messages' => $messages,
            'images' => false,
            'now' => true,
        ]));
        return self::sessionClient($session, 0);
    }

    /**
     * 前端的消息格式；提示类消息不进浮窗，返回 null
     */
    public static function toClient(WebSocketDialogMsg $msg, int $botId): ?array
    {
        $raw = Base::json2array($msg->getRawOriginal('msg'));
        $assistant = intval($msg->userid) === $botId;
        if ($msg->type === 'notice' || ($msg->type === 'template' && !$assistant)) {
            return null;
        }
        $ai = is_array($raw['ai'] ?? null) ? $raw['ai'] : null;
        $parts = [];
        $status = 'done';
        $error = '';
        if ($assistant) {
            if ($ai) {
                $status = AgentService::RUN_STATUS[$ai['status'] ?? ''] ?? 'error';
                $parts = is_array($ai['parts'] ?? null) ? $ai['parts'] : [];
                $error = (string)($ai['error'] ?? '');
            } elseif ($msg->type === 'text' && ($raw['text'] ?? '') === '...') {
                $status = 'pending';
            } elseif ($msg->type === 'template') {
                $status = 'error';
                $error = (string)($raw['content'] ?? '');
            }
            $text = $msg->type === 'template' ? '' : EmployeeReply::plainText($msg);
            if ($text !== '' && !self::hasText($parts)) {
                $parts[] = ['type' => 'text', 'id' => "msg-{$msg->id}", 'text' => $text];
            }
        } else {
            $text = $msg->type === 'text' ? EmployeeReply::plainText($msg) : WebSocketDialogMsg::previewMsg($msg);
            if ($text !== '') {
                $parts[] = ['type' => 'text', 'id' => "msg-{$msg->id}", 'text' => $text];
            }
            foreach (EmployeeReply::images($msg) as $path) {
                $parts[] = ['type' => 'image', 'path' => $path, 'url' => Base::fillUrl($path)];
            }
        }
        return [
            'id' => $msg->id,
            'session_id' => intval($msg->session_id),
            'role' => $assistant ? 'assistant' : 'user',
            'parts' => $parts,
            'status' => $status,
            'model' => $ai['model'] ?? null,
            'error' => $error ?: null,
            'feedback' => $ai['feedback'] ?? null,
            'quota_left' => isset($ai['quota_left']) ? intval($ai['quota_left']) : null,
            'page_context' => is_array($raw['page_context'] ?? null) ? $raw['page_context'] : null,
            'created_at' => $msg->created_at?->toDateTimeString(),
        ];
    }

    // ------------------------------------------------------------------

    /**
     * @return array{0: WebSocketDialog, 1: User, 2: AiEmployee} 成员和 AI 助手的私聊（没有时创建）
     */
    private static function context(User $user, bool $write = true): array
    {
        $employee = EmployeeService::ensureAssistant();
        $bot = $employee ? User::whereUserid($employee->userid)->first() : null;
        if (!$bot) {
            throw new ApiException('AI 助手不可用');
        }
        if ($write) {
            if (!EmployeeAccess::canUse($employee, intval($user->userid), EmployeeAccess::departmentIds($user))) {
                throw new ApiException('你不在 AI 助手的服务范围内');
            }
            EmployeeDialog::assertWritable($user, $bot);
        }
        $dialog = WebSocketDialog::checkUserDialog($user, $bot->userid);
        return [$dialog, $bot, $employee];
    }

    /**
     * @return array{0: WebSocketDialog, 1: User, 2: WebSocketDialogSession}
     */
    private static function ownSession(User $user, int $sessionId): array
    {
        [$dialog, $bot] = self::context($user, false);
        $session = $sessionId > 0 ? WebSocketDialogSession::whereId($sessionId)->whereDialogId($dialog->id)->first() : null;
        if (!$session) {
            throw new ApiException('会话不存在或已被删除');
        }
        return [$dialog, $bot, $session];
    }

    private static function page(WebSocketDialogSession $session, int $botId, int $beforeId): array
    {
        $query = WebSocketDialogMsg::whereDialogId($session->dialog_id)->whereSessionId($session->id);
        if ($beforeId > 0) {
            $query->where('id', '<', $beforeId);
        }
        $rows = $query->orderByDesc('id')->take(self::PAGE_SIZE + 1)->get();
        $hasMore = $rows->count() > self::PAGE_SIZE;
        $rows = $rows->take(self::PAGE_SIZE)->reverse()->values();
        $run = null;
        if ($beforeId === 0) {
            $active = $rows->filter(fn(WebSocketDialogMsg $row) => AgentService::botMsgActive($row));
            foreach ($active as $row) {
                AgentService::reconcileBotMsg($row);
                $row->refresh();
            }
            $last = $active->last(fn(WebSocketDialogMsg $row) => AgentService::botMsgActive($row));
            $runId = $last ? (string)(Base::json2array($last->getRawOriginal('msg'))['ai']['run_id'] ?? '') : '';
            if ($runId !== '') {
                try {
                    $run = AgentService::streamOf($runId);
                } catch (\Throwable) {
                    $run = null;
                }
            }
        }
        return [
            'dialog_id' => intval($session->dialog_id),
            'session' => self::sessionClient($session, 0),
            'messages' => $rows->map(fn(WebSocketDialogMsg $row) => self::toClient($row, $botId))->filter()->values()->all(),
            'has_more' => $hasMore,
            'run' => $run,
        ];
    }

    /**
     * 删一个分段：停掉生成中的回复，删消息、待办、图片；消息走软删除，与撤回一致
     */
    private static function deleteSession(WebSocketDialog $dialog, WebSocketDialogSession $session): void
    {
        WebSocketDialogMsg::whereDialogId($dialog->id)->whereSessionId($session->id)->chunkById(100, function ($rows) {
            $ids = [];
            foreach ($rows as $row) {
                $ids[] = $row->id;
                $raw = Base::json2array($row->getRawOriginal('msg'));
                if (AgentService::botMsgActive($row) && !empty($raw['ai']['run_id'])) {
                    try {
                        AgentClient::cancel((string)$raw['ai']['run_id']);
                    } catch (\Throwable) {
                        // 插件不可用时忽略，运行会自行超时收尾
                    }
                }
                if (!$row->bot) {
                    foreach (EmployeeReply::images($row) as $path) {
                        AgentService::deleteImage($path);
                    }
                }
            }
            WebSocketDialogMsgRead::whereIn('msg_id', $ids)->whereNull('read_at')->delete();
            WebSocketDialogMsgTodo::whereIn('msg_id', $ids)->delete();
            WebSocketDialogMsg::whereIn('id', $ids)->delete();
        });
        $session->delete();
    }

    private static function sent(WebSocketDialogSession $session, WebSocketDialogMsg $ask, array $reply, int $botId): array
    {
        $session->refresh();
        return [
            'session' => self::sessionClient($session, 0),
            'user_message' => self::toClient($ask, $botId),
            'message' => self::toClient($reply['message'], $botId),
            'run' => $reply['run'],
        ];
    }

    private static function sessionClient(WebSocketDialogSession $session, int $unread): array
    {
        return [
            'id' => $session->id,
            'title' => $session->title,
            'last_at' => $session->last_at?->toDateTimeString(),
            'created_at' => $session->created_at?->toDateTimeString(),
            'unread' => $unread,
        ];
    }

    private static function pushUnread(int $dialogId, int $userid): void
    {
        PushTask::push([
            'userid' => $userid,
            'msg' => [
                'type' => 'dialog',
                'mode' => 'groupUpdate',
                'data' => ['id' => $dialogId] + WebSocketDialog::generateUnread($dialogId, $userid),
            ],
        ], false);
    }

    private static function imageToken(string $path): string
    {
        $size = @getimagesize(public_path($path));
        [$width, $height] = $size ? [$size[0], $size[1]] : ['auto', 'auto'];
        return "[:IMAGE:browse:{$width}:{$height}:{$path}::]";
    }

    /**
     * 页面上下文只留引用（类型、ID、标题），最多 10 条
     */
    private static function pageContext($value): ?array
    {
        if (!is_array($value) || !is_array($value['items'] ?? null)) {
            return null;
        }
        $items = [];
        foreach (array_slice($value['items'], 0, 10) as $item) {
            if (!is_array($item) || empty($item['type'])) {
                continue;
            }
            $items[] = [
                'type' => mb_substr((string)$item['type'], 0, 30),
                'id' => is_numeric($item['id'] ?? null) ? intval($item['id']) : mb_substr((string)($item['id'] ?? ''), 0, 100),
                'title' => mb_substr((string)($item['title'] ?? ''), 0, 200),
            ];
        }
        return $items ? ['items' => $items] : null;
    }

    private static function hasText(array $parts): bool
    {
        foreach ($parts as $part) {
            if (($part['type'] ?? '') === 'text' && trim((string)($part['text'] ?? '')) !== '') {
                return true;
            }
        }
        return false;
    }
}
