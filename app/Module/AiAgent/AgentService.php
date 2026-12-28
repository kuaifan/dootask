<?php

namespace App\Module\AiAgent;

use App\Exceptions\ApiException;
use App\Models\AiAction;
use App\Models\AiConversation;
use App\Models\AiMessage;
use App\Models\ProjectTask;
use App\Models\Setting;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Module\AI;
use App\Module\AiEmployee\AssistantChat;
use App\Module\AiEmployee\EmployeeAccess;
use App\Module\AiEmployee\EmployeeNotice;
use App\Module\AiEmployee\EmployeeService;
use App\Module\AiEmployee\QuotaAlert;
use App\Module\AiEmployee\Usage;
use App\Module\AiMemory\PromptContext;
use App\Module\AiProactive\Dispatcher;
use App\Module\AiTask\TaskWork;
use App\Module\Base;
use App\Module\LongText;
use App\Module\ProjectField\ProjectFieldService;
use App\Tasks\PushTask;
use Carbon\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * DooTask Agent 业务编排：嵌入式生成（compose）的会话与发送，Run 回调落库、对账、确认与停止。
 * AI 助手对话走员工私聊（AiEmployee\EmployeeReply），回调同样在这里落库。
 * 运行本身在 AI 插件（/runs），这里只组装参数、落库和推送。
 */
class AgentService
{
    /** 嵌入式会话保留天数 */
    const COMPOSE_KEEP_DAYS = 30;
    /** 播种历史的最大消息数（插件无检查点时使用） */
    const HISTORY_LIMIT = 40;
    /** 消息生成中超过该分钟数未更新则主动对账 */
    const RECONCILE_MINUTES = 10;
    /** 插件仍报告运行中、但超过该分钟数未更新则判定中断 */
    const STALE_MINUTES = 30;

    const SCOPES = ['message', 'task', 'project', 'report-edit', 'report-analysis', 'search'];

    /** 还没结束的 Run 状态 */
    const RUN_ACTIVE = ['queued', 'running', 'waiting_confirm'];

    const CALLBACK_URL = 'http://nginx/api/assistant/run/callback';

    // ------------------------------------------------------------------
    // 会话
    // ------------------------------------------------------------------

    /**
     * 取同一对象（scope + scope_ref）的会话。没有返回 null（发送时再建）
     */
    public static function currentConversation(int $userid, string $scope, string $scopeRef): ?AiConversation
    {
        if ($scopeRef === '') {
            return null; // 无归属对象的入口（如 AI 搜索）每次新开
        }
        return AiConversation::whereUserid($userid)->whereKind('compose')
            ->whereScope($scope)->whereScopeRef($scopeRef)
            ->orderByDesc('id')->first();
    }

    public static function ownConversation(int $userid, int $id): AiConversation
    {
        $conversation = AiConversation::whereId($id)->whereUserid($userid)->whereKind('compose')->first();
        if (!$conversation) {
            throw new ApiException('会话不存在或已删除');
        }
        return $conversation;
    }

    private static function createConversation(int $userid, string $scope, string $scopeRef): AiConversation
    {
        // 同一对象只保留最近 1 个；顺带清理过期的嵌入式会话
        $stale = AiConversation::whereUserid($userid)->whereKind('compose')
            ->where(function ($query) use ($scope, $scopeRef) {
                $query->where(function ($q) use ($scope, $scopeRef) {
                    $q->whereScope($scope)->whereScopeRef($scopeRef === '' ? '-' : $scopeRef);
                })->orWhere('updated_at', '<', Carbon::now()->subDays(self::COMPOSE_KEEP_DAYS));
            })->take(50)->get();
        foreach ($stale as $item) {
            self::deleteConversation($item);
        }
        $conversation = AiConversation::createInstance([
            'userid' => $userid,
            'kind' => 'compose',
            'scope' => $scope,
            'scope_ref' => $scopeRef,
            'title' => '',
            'last_message_at' => Carbon::now(),
            'message_count' => 0,
        ]);
        $conversation->save();
        return $conversation;
    }

    /** 删除会话及其消息、图片（生成中的 Run 一并停止） */
    public static function deleteConversation(AiConversation $conversation): void
    {
        $messages = AiMessage::whereConversationId($conversation->id)->get();
        foreach ($messages as $message) {
            if ($message->role === 'assistant' && $message->isActive() && $message->run_id) {
                try {
                    AgentClient::cancel($message->run_id);
                } catch (\Throwable) {
                    // 插件不可用时忽略，Run 会自行超时收尾
                }
            }
            foreach ($message->partsArray() as $part) {
                if (($part['type'] ?? '') === 'image') {
                    self::deleteImage($part['path'] ?? '');
                }
            }
        }
        AiMessage::whereConversationId($conversation->id)->delete();
        $conversation->delete();
    }

    public static function deleteImage(string $path): void
    {
        if (!str_starts_with($path, 'uploads/assistant/') || str_contains($path, '..')) {
            return;
        }
        $file = public_path($path);
        if (is_file($file)) {
            @unlink($file);
        }
    }

    // ------------------------------------------------------------------
    // 发送 / 重新生成
    // ------------------------------------------------------------------

    /**
     * @param array $params conversation_id, scope, scope_ref, text, images, page_context, model_type, model_name, system, fd, locale
     */
    public static function send(User $user, array $params): array
    {
        $assistantId = self::assistantFor($user);
        $text = trim((string)($params['text'] ?? ''));
        $images = self::validImages((int)$user->userid, $params['images'] ?? []);
        if ($text === '' && !$images) {
            throw new ApiException('请输入内容');
        }
        if (mb_strlen($text) > 20000) {
            throw new ApiException('内容过长');
        }

        $conversationId = intval($params['conversation_id'] ?? 0);
        if ($conversationId > 0) {
            $conversation = self::ownConversation((int)$user->userid, $conversationId);
        } else {
            $scope = trim((string)($params['scope'] ?? ''));
            if (!in_array($scope, self::SCOPES, true)) {
                throw new ApiException('参数错误');
            }
            $conversation = self::createConversation((int)$user->userid, $scope, mb_substr(trim((string)($params['scope_ref'] ?? '')), 0, 100));
        }
        self::assertIdle($conversation);

        $userParts = [];
        if ($text !== '') {
            $userParts[] = ['type' => 'text', 'text' => $text];
        }
        foreach ($images as $path) {
            $userParts[] = ['type' => 'image', 'path' => $path];
        }
        $pageContext = is_array($params['page_context'] ?? null) ? $params['page_context'] : null;
        $userMessage = AiMessage::createInstance([
            'conversation_id' => $conversation->id,
            'userid' => $user->userid,
            'role' => 'user',
            'parts' => $userParts,
            'page_context' => $pageContext ? Base::array2json($pageContext) : null,
            'status' => AiMessage::STATUS_DONE,
        ]);
        $userMessage->save();

        $assistant = self::startRun($user, $assistantId, $conversation, $userMessage, $params, false);
        return [
            'conversation' => $conversation->refresh()->toClient(),
            'user_message' => $userMessage->toClient(),
            'message' => $assistant['message'],
            'run' => $assistant['run'],
        ];
    }

    /**
     * 重新生成最后一条回复；传 text 表示编辑问题（保留原图片，其后消息截断）
     */
    public static function regenerate(User $user, int $messageId, array $params): array
    {
        $assistantId = self::assistantFor($user);
        $message = AiMessage::whereId($messageId)->whereUserid($user->userid)->first();
        if (!$message) {
            throw new ApiException('消息不存在');
        }
        $conversation = self::ownConversation((int)$user->userid, $message->conversation_id);
        self::assertIdle($conversation);

        $userMessage = $message->role === 'user'
            ? $message
            : AiMessage::whereConversationId($conversation->id)->whereRole('user')->where('id', '<', $message->id)->orderByDesc('id')->first();
        if (!$userMessage) {
            throw new ApiException('找不到对应的问题');
        }
        if (isset($params['text'])) {
            $text = trim((string)$params['text']);
            $parts = array_values(array_filter($userMessage->partsArray(), fn($p) => ($p['type'] ?? '') !== 'text'));
            if ($text !== '') {
                array_unshift($parts, ['type' => 'text', 'text' => $text]);
            }
            if (!$parts) {
                throw new ApiException('请输入内容');
            }
            $userMessage->updateInstance(['parts' => $parts]);
            $userMessage->save();
        }
        // 截断：该问题之后的所有消息
        $later = AiMessage::whereConversationId($conversation->id)->where('id', '>', $userMessage->id)->get();
        foreach ($later as $item) {
            foreach ($item->partsArray() as $part) {
                if (($part['type'] ?? '') === 'image') {
                    self::deleteImage($part['path'] ?? '');
                }
            }
        }
        $removed = AiMessage::whereConversationId($conversation->id)->where('id', '>', $userMessage->id)->delete();
        $conversation->message_count = max(0, $conversation->message_count - $removed);
        $conversation->save();

        $params['page_context'] = $userMessage->page_context ? Base::json2array($userMessage->page_context) : null;
        // 检查点里已有被截掉的轮次：重置线程，从数据库历史重新播种
        $assistant = self::startRun($user, $assistantId, $conversation, $userMessage, $params, true);
        return [
            'conversation' => $conversation->refresh()->toClient(),
            'user_message' => $userMessage->toClient(),
            'message' => $assistant['message'],
            'run' => $assistant['run'],
        ];
    }

    /**
     * 嵌入式生成和 AI 搜索算 AI 助手的活，按 AI 助手的工作范围校验
     *
     * @return int AI 助手的机器人账号
     */
    private static function assistantFor(User $user): int
    {
        $assistant = EmployeeService::ensureAssistant();
        if (!$assistant || !EmployeeAccess::canUse($assistant, intval($user->userid), EmployeeAccess::departmentIds($user))) {
            throw new ApiException('你不在 AI 助手的服务范围内');
        }
        return intval($assistant->userid);
    }

    /**
     * 为 task / project 作用域的嵌入式 AI 会话补充自定义字段定义或当前任务字段摘要
     *
     * @param User $user
     * @param AiConversation $conversation
     * @param array|null $pageContext
     * @return array|null
     */
    private static function enrichCustomFieldsContext(User $user, AiConversation $conversation, ?array $pageContext): ?array
    {
        try {
            if ($conversation->scope === 'task') {
                $taskId = intval($pageContext['task_id'] ?? (ctype_digit((string)$conversation->scope_ref) ? $conversation->scope_ref : 0));
                if ($taskId > 0) {
                    $task = ProjectTask::find($taskId);
                    if ($task && (int)$task->parent_id === 0 && $task->canBeViewedBy($user)) {
                        $summary = ProjectFieldService::buildReadableSummaryForTask($task);
                        if (count($summary) > 0) {
                            $pageContext = is_array($pageContext) ? $pageContext : [];
                            $pageContext['task_custom_fields'] = $summary;
                        }
                    }
                }
            } elseif ($conversation->scope === 'project') {
                $projectId = intval($pageContext['project_id'] ?? (ctype_digit((string)$conversation->scope_ref) ? $conversation->scope_ref : 0));
                if ($projectId > 0) {
                    $fields = ProjectFieldService::listFields($projectId, false);
                    if (count($fields) > 0) {
                        $pageContext = is_array($pageContext) ? $pageContext : [];
                        $pageContext['project_custom_fields'] = array_map(static fn(array $f) => [
                            'field_id' => $f['id'],
                            'name' => $f['name'],
                            'type' => $f['type'],
                            'required' => (bool)$f['is_required'],
                        ], $fields);
                    }
                }
            }
        } catch (\Throwable) {
        }
        return $pageContext;
    }

    private static function assertIdle(AiConversation $conversation): void
    {
        $active = AiMessage::whereConversationId($conversation->id)->whereRole('assistant')
            ->whereIn('status', AiMessage::ACTIVE)->first();
        if ($active) {
            self::reconcileMessage($active);
            if ($active->isActive()) {
                throw new ApiException('上一条回复还在生成中，请稍后或先停止');
            }
        }
    }

    private static function startRun(User $user, int $assistantId, AiConversation $conversation, AiMessage $userMessage, array $params, bool $reset): array
    {
        $model = self::modelConfig(trim((string)($params['model_type'] ?? '')), trim((string)($params['model_name'] ?? '')));
        $assistant = AiMessage::createInstance([
            'conversation_id' => $conversation->id,
            'userid' => $user->userid,
            'role' => 'assistant',
            'parts' => [],
            'status' => AiMessage::STATUS_PENDING,
            'model' => mb_substr($model['name'], 0, 100),
        ]);
        $assistant->save();

        $input = ['text' => '', 'images' => []];
        foreach ($userMessage->partsArray() as $part) {
            if (($part['type'] ?? '') === 'text') {
                $input['text'] .= ($input['text'] === '' ? '' : "\n") . $part['text'];
            } elseif (($part['type'] ?? '') === 'image' && !empty($part['path'])) {
                $input['images'][] = $part['path'];
            }
        }

        $fd = intval($params['fd'] ?? 0);
        if ($fd > 0 && intval(\App\Models\WebSocket::whereFd($fd)->value('userid')) !== intval($user->userid)) {
            $fd = 0;
        }
        $pageContext = $userMessage->page_context ? Base::json2array($userMessage->page_context) : null;
        $pageContext = self::enrichCustomFieldsContext($user, $conversation, $pageContext);

        $locale = trim((string)($params['locale'] ?? '')) ?: (string)$user->lang;
        $payload = [
            'thread_id' => 'conv:' . $conversation->id,
            'kind' => 'compose',
            'scope' => $conversation->scope,
            'model' => $model,
            'user' => [
                'userid' => $user->userid,
                'token' => User::generateTokenNoDevice($user, now()->addHours(2)),
                'nickname' => $user->nickname,
                'department' => $user->getDepartmentName(),
                'lang' => $user->lang,
            ],
            'input' => $input,
            'history' => self::history($conversation, $userMessage->id),
            'reset' => $reset,
            'page_context' => $pageContext,
            'fd' => $fd,
            'locale' => str_contains(strtolower($locale), 'zh') ? 'zh' : 'en',
            'rag_enabled' => AI::ragEnabledFor((int)$user->userid) ? 1 : 0,
            'callback' => [
                'url' => self::CALLBACK_URL,
                'meta' => [
                    'type' => 'assistant',
                    'message_id' => $assistant->id,
                    'feature' => Usage::COMPOSE,
                    'employee' => $assistantId,
                    'initiator' => $user->userid,
                ],
            ],
        ];
        $payload += PromptContext::payload(intval($user->userid));
        if (!empty($params['system'])) {
            $payload['system'] = mb_substr((string)$params['system'], 0, 20000);
        }
        if ($conversation->scope === 'search') {
            // AI 搜索需要检索工具，走完整 Agent
            $payload['tier'] = 'deep';
        }

        try {
            $run = AgentClient::createRun($payload);
        } catch (ApiException $e) {
            $assistant->updateInstance(['status' => AiMessage::STATUS_ERROR, 'error' => mb_substr($e->getMessage(), 0, 500)]);
            $assistant->save();
            self::touchConversation($conversation, $reset ? 1 : 2);
            throw $e;
        }
        $assistant->updateInstance(['status' => AiMessage::STATUS_STREAMING, 'run_id' => $run['run_id']]);
        $assistant->save();
        self::touchConversation($conversation, $reset ? 1 : 2);

        return [
            'message' => $assistant->toClient(),
            'run' => [
                'id' => $run['run_id'],
                'stream_token' => $run['stream_token'],
                'events_url' => AgentClient::eventsUrl($run['run_id'], $run['stream_token']),
            ],
        ];
    }

    private static function touchConversation(AiConversation $conversation, int $added): void
    {
        $conversation->message_count += $added;
        $conversation->last_message_at = Carbon::now();
        $conversation->save();
    }

    /** 本轮之前的历史（只取文本）；插件线程没有检查点时用来播种 */
    private static function history(AiConversation $conversation, int $beforeId): array
    {
        $rows = AiMessage::whereConversationId($conversation->id)->where('id', '<', $beforeId)
            ->whereIn('status', [AiMessage::STATUS_DONE, AiMessage::STATUS_CANCELLED])
            ->orderByDesc('id')->take(self::HISTORY_LIMIT)->get()->reverse();
        $history = [];
        foreach ($rows as $row) {
            $text = $row->plainText();
            if ($text !== '') {
                $history[] = ['role' => $row->role, 'content' => $text];
            }
        }
        return $history;
    }

    /** 只接受本人经 assistant/upload 上传的图片路径 */
    public static function validImages(int $userid, $images): array
    {
        if (!is_array($images)) {
            return [];
        }
        $out = [];
        foreach (array_slice($images, 0, 10) as $path) {
            $path = ltrim(preg_replace('/^https?:\/\/[^\/]+/', '', (string)$path), '/');
            if (preg_match('#^uploads/assistant/\d{6}/' . $userid . '/[\w.-]+$#', $path) && is_file(public_path($path))) {
                $out[] = $path;
            }
        }
        return $out;
    }

    /**
     * 按机器人设置组装模型参数（与聊天机器人一致：思考档位、think 后缀兼容）
     */
    public static function modelConfig(string $type, string $name): array
    {
        if ($type === '' || $name === '') {
            throw new ApiException('请选择模型');
        }
        $setting = Base::setting('aibotSetting');
        if (!is_array($setting)) {
            $setting = [];
        }
        $apiKey = trim((string)($setting[$type . '_key'] ?? ''));
        if ($type === 'ollama' && $apiKey === '') {
            $apiKey = Base::strRandom(6);
        }
        if ($apiKey === '') {
            throw new ApiException('模型未启用');
        }
        $model = [
            'type' => $type === 'qianwen' ? 'qwen' : $type,
            'name' => $name,
            'api_key' => $apiKey,
            'base_url' => trim((string)($setting[$type . '_base_url'] ?? '')),
            'agency' => trim((string)($setting[$type . '_agency'] ?? '')),
        ];
        if (!empty($setting[$type . '_temperature'])) {
            $model['temperature'] = floatval($setting[$type . '_temperature']);
        }
        $effort = Setting::AIBotModelThinking($setting[$type . '_models'] ?? '', $name);
        if ($effort === 'off') {
            foreach (["/^(.+?)(\s+|\s*[_-]\s*)(think|thinking|reasoning)\s*$/", "/^(.+?)\s*\(\s*(think|thinking|reasoning)\s*\)\s*$/"] as $pattern) {
                if (preg_match($pattern, $name, $match) && !empty($match[1])) {
                    $model['name'] = $match[1];
                    $effort = 'medium';
                    break;
                }
            }
        }
        if ($effort !== 'off') {
            $model['thinking_effort'] = $effort;
            $model['max_tokens'] = 20000;
            $model['temperature'] = 1.0;
        }
        return $model;
    }

    // ------------------------------------------------------------------
    // Run 结果落库（回调 / 对账共用）
    // ------------------------------------------------------------------

    const RUN_STATUS = [
        'queued' => AiMessage::STATUS_STREAMING,
        'running' => AiMessage::STATUS_STREAMING,
        'waiting_confirm' => AiMessage::STATUS_WAITING,
        'done' => AiMessage::STATUS_DONE,
        'error' => AiMessage::STATUS_ERROR,
        'cancelled' => AiMessage::STATUS_CANCELLED,
    ];

    /**
     * 插件回调入口
     */
    public static function callback(array $result): void
    {
        QuotaAlert::observe($result['quota'] ?? null);
        $meta = is_array($result['meta'] ?? null) ? $result['meta'] : [];
        Usage::recordRun($result, $meta);
        if (($meta['type'] ?? '') === 'usage') {
            return; // 应用直接调用插件，只记用量
        }
        if (($meta['type'] ?? '') === 'bot') {
            self::applyBot($result, $meta);
            return;
        }
        if (($meta['type'] ?? '') === 'proactive') {
            Dispatcher::complete($result, $meta);
            return;
        }
        if (($meta['type'] ?? '') === 'task') {
            TaskWork::complete($result, $meta);
            return;
        }
        $message = AiMessage::whereId(intval($meta['message_id'] ?? 0))->first();
        if ($message && $message->run_id === (string)($result['run_id'] ?? '')) {
            self::applyResult($message, $result);
        }
    }

    public static function applyResult(AiMessage $message, array $result): void
    {
        $status = self::RUN_STATUS[$result['status'] ?? ''] ?? AiMessage::STATUS_ERROR;
        if (!$message->isActive() && in_array($status, AiMessage::ACTIVE, true)) {
            return; // 已是终态（迟到的中间回调），不再回退
        }
        $message->updateInstance([
            'parts' => CardService::mergeCardState($message->partsArray(), is_array($result['parts'] ?? null) ? $result['parts'] : []),
            'status' => $status,
            'usage' => is_array($result['usage'] ?? null) ? $result['usage'] : null,
            'error' => mb_substr((string)($result['error'] ?? ''), 0, 500),
        ]);
        if (!empty($result['model'])) {
            $message->model = mb_substr((string)$result['model'], 0, 100);
        }
        $message->save();

        if (!in_array($status, AiMessage::ACTIVE, true)) {
            self::recordActions($result, (int)$message->userid, $message->id, 0);
            $conversation = AiConversation::find($message->conversation_id);
            if ($conversation && $conversation->title === '') {
                $first = AiMessage::whereConversationId($conversation->id)->whereRole('user')->orderBy('id')->first();
                $title = $first ? $first->plainText() : '';
                // 取不到标题时留空，客户端显示「新会话」（按当前语言翻译）
                $conversation->title = mb_substr(preg_replace('/\s+/', ' ', $title), 0, 30);
                $conversation->save();
            }
        }

        PushTask::push([
            'userid' => $message->userid,
            'msg' => [
                'type' => 'aiAssistant',
                'action' => 'message',
                'data' => $message->toClient(),
            ],
        ], false);
    }

    private static function recordActions(array $result, int $userid, int $messageId, int $dialogMsgId): void
    {
        $runId = (string)($result['run_id'] ?? '');
        if ($runId === '' || AiAction::whereRunId($runId)->exists()) {
            return;
        }
        foreach (array_slice(is_array($result['actions'] ?? null) ? $result['actions'] : [], 0, 100) as $action) {
            if (!is_array($action) || empty($action['command'])) {
                continue;
            }
            $confirm = is_array($action['confirm'] ?? null) ? $action['confirm'] : [];
            AiAction::createInstance([
                'userid' => $userid,
                'message_id' => $messageId,
                'dialog_msg_id' => $dialogMsgId,
                'run_id' => $runId,
                'command' => mb_substr((string)$action['command'], 0, 100),
                'args' => is_array($action['args'] ?? null) ? $action['args'] : [],
                'risk' => ($action['risk'] ?? '') === 'danger' ? 'danger' : 'write',
                'confirmed_by' => ($confirm['status'] ?? '') === 'approved' ? intval($confirm['by'] ?? 0) : 0,
                'ok' => !empty($action['ok']),
                'error' => mb_substr((string)($action['message'] ?? ($action['code'] ?? '')), 0, 500),
                'undo' => is_array($action['undo'] ?? null) ? $action['undo'] : null,
            ])->save();
        }
    }

    /**
     * 生成中的消息超过 10 分钟没更新：向插件查询并落库；插件已丢失则标记中断
     */
    public static function reconcileMessage(AiMessage $message): void
    {
        if (!$message->isActive() || !$message->updated_at
            || $message->updated_at->gt(Carbon::now()->subMinutes(self::RECONCILE_MINUTES))) {
            return;
        }
        $result = null;
        if ($message->run_id) {
            try {
                $result = AgentClient::getRun($message->run_id);
            } catch (\Throwable) {
                return; // 插件暂时不可用，下次再对账
            }
        }
        if ($result && in_array($result['status'] ?? '', ['queued', 'running'], true)
            && $message->updated_at->lt(Carbon::now()->subMinutes(self::STALE_MINUTES))) {
            $result = null; // 插件进程中断遗留的运行记录
        }
        if ($result === null) {
            $message->updateInstance(['status' => AiMessage::STATUS_ERROR, 'error' => '回复中断，请重试']);
            $message->save();
            return;
        }
        if (($result['status'] ?? '') === 'waiting_confirm' || in_array($result['status'] ?? '', ['queued', 'running'], true)) {
            $message->touch(); // 仍在进行，推迟下次对账
        }
        self::applyResult($message, $result);
    }

    public static function reconcileConversation(AiConversation $conversation): void
    {
        $active = AiMessage::whereConversationId($conversation->id)->whereRole('assistant')
            ->whereIn('status', AiMessage::ACTIVE)->get();
        foreach ($active as $message) {
            self::reconcileMessage($message);
        }
    }

    // ------------------------------------------------------------------
    // 停止 / 确认
    // ------------------------------------------------------------------

    public static function ownMessage(int $userid, int $messageId): AiMessage
    {
        $message = AiMessage::whereId($messageId)->whereUserid($userid)->whereRole('assistant')->first();
        if (!$message || !$message->run_id) {
            throw new ApiException('消息不存在');
        }
        return $message;
    }

    /** 聊天机器人消息：仅发起人可操作 */
    public static function botRunOf(int $userid, int $dialogMsgId): string
    {
        $msg = WebSocketDialogMsg::find($dialogMsgId);
        $ai = $msg ? (Base::json2array($msg->getRawOriginal('msg'))['ai'] ?? null) : null;
        if (!is_array($ai) || empty($ai['run_id'])) {
            throw new ApiException('消息不存在');
        }
        if (intval($ai['initiator'] ?? 0) !== $userid) {
            throw new ApiException('仅发起人可以操作');
        }
        return (string)$ai['run_id'];
    }

    /**
     * 重新订阅生成中的事件流（刷新页面后）；已结束返回 null
     */
    public static function streamOf(string $runId): ?array
    {
        $run = AgentClient::getRun($runId);
        if (!$run || !in_array($run['status'] ?? '', ['queued', 'running', 'waiting_confirm'], true) || empty($run['stream_token'])) {
            return null;
        }
        return [
            'id' => $runId,
            'stream_token' => $run['stream_token'],
            'events_url' => AgentClient::eventsUrl($runId, $run['stream_token']),
        ];
    }

    /** 机器人消息的 run_id（对话成员可查看） */
    public static function botRunForMember(int $dialogMsgId): string
    {
        $msg = WebSocketDialogMsg::find($dialogMsgId);
        if (!$msg) {
            throw new ApiException('消息不存在');
        }
        WebSocketDialog::checkDialog($msg->dialog_id);
        $ai = Base::json2array($msg->getRawOriginal('msg'))['ai'] ?? null;
        if (!is_array($ai) || empty($ai['run_id'])) {
            throw new ApiException('消息不存在');
        }
        return (string)$ai['run_id'];
    }

    public static function cancel(string $runId): void
    {
        AgentClient::cancel($runId);
    }

    public static function resume(string $runId, string $confirmId, bool $approved, int $by): array
    {
        if ($confirmId === '') {
            throw new ApiException('参数错误');
        }
        return AgentClient::resume($runId, $confirmId, $approved, $by);
    }

    // ------------------------------------------------------------------
    // 聊天机器人
    // ------------------------------------------------------------------

    /**
     * 员工的回复消息：把 Run 写进消息的 ai 字段，供客户端订阅过程、渲染确认卡。
     * 行锁保证不会盖掉先到的回调。
     *
     * @param array $ai initiator 发起人、ask 提问消息ID、model 模型名
     */
    public static function attachBotRun(int $dialogMsgId, string $runId, array $ai): void
    {
        $attached = WebSocketDialogMsg::transaction(function () use ($dialogMsgId, $runId, $ai) {
            $msg = WebSocketDialogMsg::whereId($dialogMsgId)->lockForUpdate()->first();
            if (!$msg) {
                return null;
            }
            $data = Base::json2array($msg->getRawOriginal('msg'));
            if (!empty($data['ai'])) {
                return null; // 回调已先到
            }
            $data['ai'] = $ai + ['run_id' => $runId, 'status' => 'running', 'parts' => []];
            $msg->updateInstance(['msg' => $data]);
            $msg->save();
            return [$msg, $data];
        });
        if ($attached) {
            self::pushBotMsg(...$attached);
            AssistantChat::pushMessage($attached[0], intval($ai['initiator']));
        }
    }

    /**
     * 还没开始就失败（创建运行出错）：原因写进回复
     */
    public static function failBotMsg(WebSocketDialogMsg $msg, array $ai, string $error): void
    {
        $ai += ['run_id' => '', 'parts' => []];
        $ai['status'] = 'error';
        $ai['error'] = $error;
        self::finishBot($msg, $error, $ai);
    }

    /**
     * 员工回复是否还没结束（占位还没挂上运行也算）
     */
    public static function botMsgActive(WebSocketDialogMsg $msg): bool
    {
        if (!$msg->bot || $msg->type !== 'text') {
            return false;
        }
        $data = Base::json2array($msg->getRawOriginal('msg'));
        $ai = $data['ai'] ?? null;
        if (is_array($ai)) {
            return in_array($ai['status'] ?? '', self::RUN_ACTIVE, true);
        }
        return ($data['text'] ?? '') === '...';
    }

    /**
     * 员工回复对账：插件那边已结束或已丢失时落库，避免一直转、卡住分段
     */
    public static function reconcileBotMsg(WebSocketDialogMsg $msg): void
    {
        if (!self::botMsgActive($msg)) {
            return;
        }
        $ai = Base::json2array($msg->getRawOriginal('msg'))['ai'] ?? null;
        $meta = [
            'dialog_id' => $msg->dialog_id,
            'msg_id' => $msg->id,
            'bot_uid' => $msg->userid,
            'initiator' => intval($ai['initiator'] ?? 0),
        ];
        $lost = ['status' => 'error', 'error' => '回复中断，请重试'];
        if (!is_array($ai) || empty($ai['run_id'])) {
            // 占位发出后没能挂上运行（进程中断）
            if ($msg->created_at && $msg->created_at->lt(Carbon::now()->subMinutes(2))) {
                self::applyBot($lost, $meta);
            }
            return;
        }
        try {
            $result = AgentClient::getRun((string)$ai['run_id']);
        } catch (\Throwable) {
            return; // 插件暂时不可用，下次再对账
        }
        if ($result && in_array($result['status'] ?? '', ['queued', 'running'], true)) {
            if ($msg->updated_at && $msg->updated_at->gt(Carbon::now()->subMinutes(self::STALE_MINUTES))) {
                return;
            }
            $result = null; // 插件进程中断遗留的运行记录
        }
        self::applyBot($result ?: $lost + ['run_id' => (string)$ai['run_id']], $meta);
    }

    private static function applyBot(array $result, array $meta): void
    {
        $msgId = intval($meta['msg_id'] ?? 0);
        $lock = Cache::lock("ai-bot-msg:{$msgId}", 10);
        if (!$lock->block(10)) {
            return;
        }
        try {
            $msg = WebSocketDialogMsg::whereId($msgId)->whereDialogId(intval($meta['dialog_id'] ?? 0))->first();
            if ($msg && intval($msg->userid) === intval($meta['bot_uid'] ?? 0)) {
                self::applyBotLocked($msg, $result, $meta);
            }
        } finally {
            $lock->release();
        }
    }

    private static function applyBotLocked(WebSocketDialogMsg $msg, array $result, array $meta): void
    {
        $data = Base::json2array($msg->getRawOriginal('msg'));
        $old = is_array($data['ai'] ?? null) ? $data['ai'] : [];
        if ($msg->type !== 'text' || ($old && !in_array($old['status'] ?? '', self::RUN_ACTIVE, true))) {
            return; // 已经写过最终结果（重复或迟到的回调）
        }
        $runId = (string)($result['run_id'] ?? '');
        if (!empty($old['run_id']) && $runId !== '' && $old['run_id'] !== $runId) {
            return; // 重新生成前那次运行的迟到回调
        }
        $status = (string)($result['status'] ?? 'error');
        $ai = array_merge($old, [
            'run_id' => $runId ?: (string)($old['run_id'] ?? ''),
            'initiator' => intval($old['initiator'] ?? ($meta['initiator'] ?? 0)),
            'status' => $status,
            'parts' => CardService::mergeCardState(
                is_array($old['parts'] ?? null) ? $old['parts'] : [],
                is_array($result['parts'] ?? null) ? $result['parts'] : []
            ),
            'error' => (string)($result['error'] ?? ''),
        ]);
        $current = ($data['text'] ?? '') === '...' ? '' : (string)($data['text'] ?? '');
        $text = array_key_exists('text', $result) ? (string)$result['text'] : $current;
        if (in_array($status, self::RUN_ACTIVE, true)) {
            if ($text !== '' && !LongText::exceeds($text)) {
                $data['text'] = $text;
            }
            $data['ai'] = $ai;
            $msg->updateInstance(['msg' => $data]);
            $msg->save();
            self::pushBotMsg($msg, $data);
            AssistantChat::pushMessage($msg, $ai['initiator']);
            if ($status === 'waiting_confirm' && ($old['status'] ?? '') !== 'waiting_confirm') {
                EmployeeNotice::replied($msg, $ai['initiator']);
            }
            return;
        }
        // 出错、停止只记在 ai.status / ai.error（存原文），客户端按各自语言显示，不写进正文
        self::finishBot($msg, $text === '' ? '...' : $text, $ai);
        self::recordActions($result, $ai['initiator'], 0, $msg->id);
    }

    /**
     * 写入最终正文（超长转成长文本消息），并提醒发起人
     */
    private static function finishBot(WebSocketDialogMsg $msg, string $text, array $ai): void
    {
        $type = 'text';
        $key = null;
        $data = ['type' => 'md', 'text' => $text];
        if (LongText::exceeds($text) && $long = LongText::store($msg->dialog_id, $text, true)) {
            $type = 'longtext';
            $key = $long['desc'];
            $data = $long;
        }
        $data['ai'] = $ai;
        $result = WebSocketDialogMsg::sendMsg("change-{$msg->id}", $msg->dialog_id, $type, $data, $msg->userid, false, false, true, $key);
        if (Base::isSuccess($result)) {
            $msg = $result['data'];
        }
        $initiator = intval($ai['initiator'] ?? 0);
        AssistantChat::pushMessage($msg, $initiator);
        EmployeeNotice::replied($msg, $initiator);
    }

    public static function pushBotMsg(WebSocketDialogMsg $msg, array $data): void
    {
        $dialog = WebSocketDialog::find($msg->dialog_id);
        $dialog?->pushMsg('update', [
            'id' => $msg->id,
            'type' => $msg->type,
            'mtype' => $msg->mtype,
            'msg' => $data,
        ]);
    }

    // ------------------------------------------------------------------
    // 图片 / 反馈
    // ------------------------------------------------------------------

    /** 保存对话图片（base64 dataUrl），返回 {path, url} */
    public static function upload(int $userid, string $dataUrl): array
    {
        if (strlen($dataUrl) > 15 * 1024 * 1024) {
            throw new ApiException('图片过大');
        }
        $result = Base::image64save([
            'image64' => $dataUrl,
            'path' => 'uploads/assistant/' . date('Ym') . '/' . $userid . '/',
            'autoThumb' => false,
        ]);
        if (Base::isError($result)) {
            throw new ApiException($result['msg'] ?: '图片保存失败');
        }
        return ['path' => $result['data']['path'], 'url' => $result['data']['url']];
    }

    public static function feedback(int $userid, int $messageId, string $feedback, string $reason): AiMessage
    {
        if (!in_array($feedback, ['', 'like', 'dislike'], true)) {
            throw new ApiException('参数错误');
        }
        $message = AiMessage::whereId($messageId)->whereUserid($userid)->whereRole('assistant')->first();
        if (!$message) {
            throw new ApiException('消息不存在');
        }
        $message->feedback = $feedback;
        $message->feedback_reason = $feedback === 'dislike' ? mb_substr($reason, 0, 500) : '';
        $message->save();
        return $message;
    }
}
