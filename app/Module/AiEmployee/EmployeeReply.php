<?php

namespace App\Module\AiEmployee;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\User;
use App\Models\WebSocket;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Module\AI;
use App\Module\AiAgent\AgentClient;
use App\Module\AiAgent\AgentService;
use App\Module\AiMemory\PromptContext;
use App\Module\Apps;
use App\Module\Base;
use App\Module\LongText;
use Illuminate\Support\Facades\Cache;

/**
 * 成员找员工：私聊、群、任务讨论区发消息，或在 AI 助手浮窗里提问，都走这里创建一次运行
 *
 * 运行永远以发起人的身份执行；过程看事件流，最终正文由回调写回（AgentService::applyBot）。
 * 私聊按分段各跑各的：提问、上下文、回复都留在提问所在的分段，同一分段同时只跑一个。
 */
class EmployeeReply
{
    public const CLEAR_NOTICE = '上下文已清空';
    private const CLEAR_COMMANDS = [':clear', ':reset', ':restart', ':new', ':清空上下文', ':重置上下文', ':重启', ':重启对话'];
    private const CLIENT_VERSION = '0.41.11';
    private const HISTORY_LIMIT = 40;
    private const IMAGE_LIMIT = 10;
    /** 占位消息超过该秒数还没挂上运行，视为创建失败遗留 */
    private const PLACEHOLDER_STALE = 120;

    /**
     * 会话里收到成员的消息（BotReceiveMsgTask）
     *
     * @param WebSocketDialogMsg $msg 成员发的消息
     * @param WebSocketDialog $dialog
     * @param User $bot AI 账号
     * @param string $text 提取好的正文
     * @param string|null $quote 引用的正文
     * @param bool $mentioned 是否被 @
     * @param array $client 发送方客户端 {platform, version}
     * @return void
     */
    public static function handle(WebSocketDialogMsg $msg, WebSocketDialog $dialog, User $bot, string $text, ?string $quote, bool $mentioned, array $client): void
    {
        // 带留言的转发只处理留言那一条；浮窗发的由浮窗接口直接起运行
        if (Base::val($msg->msg, 'forward_data.leave') || Base::val($msg->msg, 'origin') === 'float') {
            return;
        }
        $group = $dialog->type === 'group';
        if ($group && !$mentioned) {
            return;
        }
        try {
            $user = $msg->user;
            $employee = self::employeeFor($user, $bot, $group);
            if (in_array($client['platform'] ?? '', ['win', 'mac', 'web'], true)
                && !Base::judgeClientVersion(self::CLIENT_VERSION, $client['version'] ?? '')) {
                throw new ApiException('当前客户端版本低（所需版本≥v0.41.11）。');
            }
            if (in_array($text, self::CLEAR_COMMANDS, true)) {
                self::clear($msg, $dialog, $bot, $user);
                return;
            }
            if (!$group) {
                AssistantChat::pushMessage($msg, intval($user->userid));
            }
            self::reply($msg, $dialog, $employee, $bot, $user, ['quote' => $quote]);
        } catch (ApiException $e) {
            self::notice($dialog, $bot, intval($msg->session_id), 'template', [
                'type' => 'content',
                'content' => $e->getMessage(),
            ]);
        }
    }

    /**
     * 群里只 @ 员工没写内容：回一句招呼，提示把要求写在 @ 后面；不起运行、不计用量
     *
     * 和报错提示一样存原文，由客户端按各自的语言翻译（群里每个人语言可能不同）
     *
     * @param WebSocketDialogMsg $msg 成员发的消息
     * @param WebSocketDialog $dialog
     * @param User $bot AI 账号
     * @return void
     */
    public static function greet(WebSocketDialogMsg $msg, WebSocketDialog $dialog, User $bot): void
    {
        if ($dialog->type !== 'group') {
            return;
        }
        try {
            self::employeeFor($msg->user, $bot, true);
            $content = '在的，有什么要我做的？请把要求写在 @ 后面发给我。';
        } catch (ApiException $e) {
            $content = $e->getMessage();
        }
        self::notice($dialog, $bot, intval($msg->session_id), 'template', [
            'type' => 'content',
            'content' => $content,
        ]);
    }

    /**
     * 为一条提问起运行（私聊、群、浮窗共用）
     *
     * @param WebSocketDialogMsg $ask 提问
     * @param array $options quote 引用正文、fd 浏览器连接（浮窗）、locale 界面语言、target 重新生成时复用的回复
     * @return array{message: WebSocketDialogMsg, run: array|null} 回复消息；创建运行失败时 run 为 null，失败原因写在回复里
     */
    public static function reply(WebSocketDialogMsg $ask, WebSocketDialog $dialog, AiEmployee $employee, User $bot, User $user, array $options = []): array
    {
        if (!Apps::isInstalled('ai')) {
            throw new ApiException('应用「AI Assistant」未安装');
        }
        $group = $dialog->type === 'group';
        $feature = $group ? Usage::GROUP : (Base::val($ask->msg, 'origin') === 'float' ? Usage::FLOATER : Usage::PRIVATE);
        $setting = EmployeeService::modelSetting();
        // 会话里选的模型只在私聊生效，群里一律用员工的默认模型
        $selected = $group ? null : EmployeeDialog::selected($dialog, intval($user->userid));
        $model = EmployeeModel::resolve($employee->model, $setting, $selected);
        if (!$model) {
            throw new ApiException('没有可用的模型，请联系管理员');
        }
        $input = self::input($ask, $options['quote'] ?? null);
        if ($input['text'] === '' && !$input['images']) {
            throw new ApiException('请输入内容');
        }
        $target = $options['target'] ?? null;
        $sessionId = intval($ask->session_id);

        $lock = $group || !$sessionId ? null : Cache::lock("ai-employee-session:{$sessionId}", 10);
        if ($lock && !$lock->block(5)) {
            throw new ApiException('上一条回复还在生成中，请稍后或先停止');
        }
        try {
            if ($lock) {
                self::assertIdle($dialog, $sessionId, $target?->id ?? 0);
            }
            $quota = EmployeeQuota::take($employee, $user, $feature);
            $reply = $target ? self::restart($target) : self::placeholder($ask, $dialog, $bot);
        } finally {
            $lock?->release();
        }

        $fd = intval($options['fd'] ?? 0);
        if ($fd > 0 && intval(WebSocket::whereFd($fd)->value('userid')) !== intval($user->userid)) {
            $fd = 0;
        }
        $locale = trim((string)($options['locale'] ?? '')) ?: (string)$user->lang;
        $pageContext = Base::val($ask->msg, 'page_context');
        $payload = [
            'thread_id' => self::threadId($dialog, $user, $bot, $sessionId),
            // 群里不沿用上下文，只带最近的聊天记录；重新生成时检查点里有被替换的那一轮
            'reset' => $group || $target !== null,
            'kind' => 'bot',
            'mode' => EmployeeMode::effective($employee, $dialog, intval($user->userid)),
            'model' => AgentService::modelConfig($model['type'], $model['name']),
            'user' => [
                'userid' => $user->userid,
                'token' => User::generateTokenNoDevice($user, now()->addHours(2)),
                'nickname' => $user->nickname,
                'department' => $user->getDepartmentName(),
                'lang' => $user->lang,
            ],
            'employee' => [
                'userid' => $bot->userid,
                'name' => $bot->nickname,
                'preset' => (string)$employee->preset,
                'skills' => $employee->skills,
                'instructions' => (string)$employee->instructions,
            ],
            'input' => $input,
            'system' => EmployeePrompt::build($ask, $dialog, $bot),
            'history' => $group ? [] : self::history($ask),
            'proactive_context' => $group ? '' : self::proactiveContext($ask),
            'page_context' => is_array($pageContext) ? $pageContext : null,
            'fd' => $fd,
            'locale' => !$locale || str_contains(strtolower($locale), 'zh') ? 'zh' : 'en',
            'rag_enabled' => AI::ragEnabledFor(intval($user->userid)) ? 1 : 0,
            'callback' => [
                'url' => AgentService::CALLBACK_URL,
                'meta' => [
                    'type' => 'bot',
                    'dialog_id' => $dialog->id,
                    'msg_id' => $reply->id,
                    'bot_uid' => $bot->userid,
                    'initiator' => $user->userid,
                    'feature' => $feature,
                    'employee' => $bot->userid,
                ],
            ],
        ];
        if (!$group) {
            $payload += PromptContext::payload(intval($user->userid));
        }
        $ai = ['initiator' => intval($user->userid), 'ask' => $ask->id, 'model' => $model['name']];
        if ($quota['left'] !== null && $quota['left'] <= EmployeeQuota::HINT_LEFT) {
            $ai['quota_left'] = $quota['left'];
        }
        try {
            $created = AgentClient::createRun($payload);
        } catch (ApiException $e) {
            EmployeeQuota::giveBack($quota['key']);
            AgentService::failBotMsg($reply, $ai, $e->getMessage());
            return ['message' => $reply->refresh(), 'run' => null];
        }
        AgentService::attachBotRun($reply->id, $created['run_id'], $ai);
        return [
            'message' => $reply->refresh(),
            'run' => [
                'id' => $created['run_id'],
                'stream_token' => $created['stream_token'],
                'events_url' => AgentClient::eventsUrl($created['run_id'], $created['stream_token']),
            ],
        ];
    }

    /**
     * 重新生成回复；传 text 表示先改问题。只能作用于所在分段的最后一轮，仅发起人
     *
     * @param User $user
     * @param int $replyId 回复消息ID
     * @param string|null $text 新的问题文本
     * @param array $options 同 reply
     * @return array 同 reply，另带 ask（提问消息）
     */
    public static function regenerate(User $user, int $replyId, ?string $text, array $options = []): array
    {
        $reply = WebSocketDialogMsg::whereId($replyId)->first();
        $dialog = $reply ? WebSocketDialog::find($reply->dialog_id) : null;
        $ai = $reply ? Base::json2array($reply->getRawOriginal('msg'))['ai'] ?? null : null;
        if (!$dialog || !is_array($ai) || $dialog->type !== 'user') {
            throw new ApiException('消息不存在');
        }
        if (intval($ai['initiator'] ?? 0) !== intval($user->userid)) {
            throw new ApiException('仅发起人可以操作');
        }
        $bot = EmployeeDialog::botOf($dialog, intval($user->userid));
        $ask = WebSocketDialogMsg::whereId(intval($ai['ask'] ?? 0))->whereDialogId($dialog->id)->first();
        if (!$bot || intval($reply->userid) !== intval($bot->userid) || !$ask || intval($ask->userid) !== intval($user->userid)) {
            throw new ApiException('消息不存在');
        }
        if (WebSocketDialogMsg::whereDialogId($dialog->id)->whereSessionId($reply->session_id)->where('id', '>', $reply->id)->exists()) {
            throw new ApiException('只能重新生成最后一条回复');
        }
        EmployeeDialog::assertWritable($user, $bot);
        $employee = self::employeeFor($user, $bot, false);
        if ($text !== null) {
            $ask = self::editAsk($ask, $user, $text);
        }
        return self::reply($ask, $dialog, $employee, $bot, $user, $options + ['target' => $reply]) + ['ask' => $ask];
    }

    /**
     * 当前用户能用的员工（停用、不在服务范围、群里不允许 @ 时拒绝）
     */
    public static function employeeFor(User $user, User $bot, bool $group): AiEmployee
    {
        $employee = EmployeeService::byBot(intval($bot->userid));
        if (!$employee || !$employee->isActive()) {
            throw new ApiException('继续对话请找 AI 助手');
        }
        if (!EmployeeAccess::canUse($employee, intval($user->userid), EmployeeAccess::departmentIds($user))) {
            throw new ApiException('你不在这个员工的服务范围内');
        }
        if ($group && !EmployeeAccess::canMention($employee)) {
            throw new ApiException('这个员工不能在群里被 @');
        }
        return $employee;
    }

    /**
     * 清空上下文：换插件线程，并在分段里留一条提示，播种历史到这里为止
     */
    private static function clear(WebSocketDialogMsg $msg, WebSocketDialog $dialog, User $bot, User $user): void
    {
        AgentClient::resetThread(self::threadId($dialog, $user, $bot, intval($msg->session_id)));
        self::notice($dialog, $bot, intval($msg->session_id), 'notice', [
            'notice' => self::CLEAR_NOTICE,
            'source' => 'ai',
        ]);
    }

    private static function notice(WebSocketDialog $dialog, User $bot, int $sessionId, string $type, array $data): void
    {
        WebSocketDialogMsg::sendMsg(null, $dialog->id, $type, $data, $bot->userid, false, false, true, null, $sessionId ?: null);
    }

    /**
     * 同一分段同时只跑一个；卡住的先对账，插件已丢失的会被结束为中断
     */
    private static function assertIdle(WebSocketDialog $dialog, int $sessionId, int $exceptId): void
    {
        $rows = WebSocketDialogMsg::whereDialogId($dialog->id)->whereSessionId($sessionId)->whereBot(1)
            ->where('id', '!=', $exceptId)->orderByDesc('id')->take(5)->get();
        foreach ($rows as $row) {
            if (AgentService::botMsgActive($row)) {
                AgentService::reconcileBotMsg($row);
                if (AgentService::botMsgActive($row->refresh())) {
                    throw new ApiException('上一条回复还在生成中，请稍后或先停止');
                }
            }
        }
    }

    /**
     * 先发一条占位消息，过程和结果都落在它上面
     */
    private static function placeholder(WebSocketDialogMsg $ask, WebSocketDialog $dialog, User $bot): WebSocketDialogMsg
    {
        // 之后没有人再说话时不用带引用
        $newer = WebSocketDialogMsg::whereDialogId($dialog->id)
            ->whereSessionId($ask->session_id)
            ->where('id', '>', $ask->id)
            ->whereBot(0)
            ->whereNotIn('type', ['notice', 'template'])
            ->exists();
        $result = WebSocketDialogMsg::sendMsg($newer ? "reply-{$ask->id}" : null, $dialog->id, 'text', [
            'type' => 'md',
            'text' => '...',
        ], $bot->userid, false, false, true, null, intval($ask->session_id) ?: null);
        if (Base::isError($result)) {
            throw new ApiException($result['msg']);
        }
        return $result['data'];
    }

    /**
     * 重新生成：原回复清回占位，位置不变
     */
    private static function restart(WebSocketDialogMsg $reply): WebSocketDialogMsg
    {
        $data = Base::json2array($reply->getRawOriginal('msg'));
        $data = ['type' => 'md', 'text' => '...'] + array_intersect_key($data, array_flip(['reply_data']));
        $reply->updateInstance(['type' => 'text', 'mtype' => 'text', 'msg' => $data, 'key' => '']);
        $reply->save();
        AgentService::pushBotMsg($reply, $data);
        return $reply;
    }

    /**
     * 改问题：保留原来的图片，文字换成新的
     */
    private static function editAsk(WebSocketDialogMsg $ask, User $user, string $text): WebSocketDialogMsg
    {
        $text = trim($text);
        if ($ask->type !== 'text') {
            throw new ApiException('此消息不支持此操作');
        }
        $raw = Base::json2array($ask->getRawOriginal('msg'));
        preg_match_all('/\[:IMAGE:browse:[^\]]*?:\]/', (string)($raw['text'] ?? ''), $match);
        $html = self::textHtml($text) . implode('', array_map(fn($image) => "<p>{$image}</p>", $match[0]));
        if ($html === '') {
            throw new ApiException('请输入内容');
        }
        if (mb_strlen($text) > 20000) {
            throw new ApiException('内容过长');
        }
        // 浮窗提问的来源和页面信息保留
        $data = ['text' => $html, 'type' => ''] + array_intersect_key($raw, array_flip(['origin', 'page_context']));
        $result = WebSocketDialogMsg::sendMsg("update-{$ask->id}", $ask->dialog_id, 'text', $data, $user->userid);
        if (Base::isError($result)) {
            throw new ApiException($result['msg']);
        }
        return $result['data'];
    }

    /**
     * 纯文本转成聊天消息的 html（每行一段）
     */
    public static function textHtml(string $text): string
    {
        $text = trim($text);
        if ($text === '') {
            return '';
        }
        $lines = preg_split('/\r\n|\r|\n/', $text);
        return implode('', array_map(fn($line) => '<p>' . ($line === '' ? '<br/>' : htmlspecialchars($line, ENT_QUOTES)) . '</p>', $lines));
    }

    private static function threadId(WebSocketDialog $dialog, User $user, User $bot, int $sessionId): string
    {
        // 私聊沿用升级前的格式，原来的上下文接得上；群里同时 @ 几个员工时各用各的线程
        $key = $dialog->type === 'group'
            ? "employee_{$bot->userid}"
            : ($sessionId ? "session_{$sessionId}" : '');
        return "bot:{$dialog->id}:{$user->userid}:{$key}";
    }

    /**
     * 提问的文字和图片；图片只认主程序里的上传文件
     *
     * @return array{text: string, images: string[]}
     */
    public static function input(WebSocketDialogMsg $ask, ?string $quote = null): array
    {
        $images = self::images($ask);
        $text = $ask->type === 'file' && $images ? '' : trim(self::stripImages($ask->extractMessageContent()));
        if ($quote) {
            $text = <<<EOF
                <quoted_content>
                {$quote}
                </quoted_content>

                上述 quoted_content 标签中的内容为引用。

                {$text}
                EOF;
        }
        return ['text' => $text, 'images' => $images];
    }

    /**
     * @return string[] 原图的相对路径
     */
    public static function images(WebSocketDialogMsg $msg): array
    {
        $raw = Base::json2array($msg->getRawOriginal('msg'));
        $paths = [];
        if ($msg->type === 'file') {
            if (in_array(strtolower((string)($raw['ext'] ?? '')), ['jpg', 'jpeg', 'webp', 'png', 'gif'], true)) {
                $paths[] = (string)($raw['path'] ?? '');
            }
        } elseif ($msg->type === 'text') {
            preg_match_all('/\[:IMAGE:browse:[^:]*:[^:]*:([^:\]]+)::\]/', (string)($raw['text'] ?? ''), $match);
            $paths = $match[1];
        }
        $out = [];
        foreach ($paths as $path) {
            $path = Base::thumbRestore(ltrim($path, '/'));
            if (str_starts_with($path, 'uploads/') && !str_contains($path, '..') && is_file(public_path($path))) {
                $out[] = $path;
            }
        }
        return array_slice(array_values(array_unique($out)), 0, self::IMAGE_LIMIT);
    }

    /**
     * 去掉正文里的图片（图片另走 images）：markdown 图片和转 markdown 后被转义的 [:IMAGE:...] 标记
     */
    private static function stripImages(string $markdown): string
    {
        return preg_replace(['/!\[[^\]]*\]\([^)]*\)/', '/\\\\?\[:IMAGE:.*?:\\\\?\]/s'], '', $markdown);
    }

    /**
     * 分段里这一问之前的对话（只取文字），插件线程没有检查点时用来播种；清空上下文以前的不带
     */
    private static function history(WebSocketDialogMsg $ask): array
    {
        $rows = WebSocketDialogMsg::whereDialogId($ask->dialog_id)->whereSessionId($ask->session_id)
            ->where('id', '<', $ask->id)->orderByDesc('id')->take(self::HISTORY_LIMIT)->get();
        $history = [];
        foreach ($rows as $row) {
            if ($row->type === 'notice' && Base::val($row->msg, 'notice') === self::CLEAR_NOTICE) {
                break;
            }
            $text = self::plainText($row);
            if ($text !== '') {
                array_unshift($history, ['role' => $row->bot ? 'assistant' : 'user', 'content' => $text]);
            }
        }
        return $history;
    }

    /**
     * 上一问之后 AI 主动发的消息正文；线程已有检查点时插件把它放在本轮输入前面，让 AI 知道刚才发过什么
     */
    private static function proactiveContext(WebSocketDialogMsg $ask): string
    {
        $rows = WebSocketDialogMsg::whereDialogId($ask->dialog_id)->whereSessionId($ask->session_id)
            ->where('id', '<', $ask->id)->orderByDesc('id')->take(self::HISTORY_LIMIT)->get();
        $texts = [];
        foreach ($rows as $row) {
            if (!$row->bot || ($row->type === 'notice' && Base::val($row->msg, 'notice') === self::CLEAR_NOTICE)) {
                break;
            }
            $text = Base::val($row->msg, 'ai.proactive') ? self::plainText($row) : '';
            if ($text !== '') {
                array_unshift($texts, $text);
            }
        }
        return implode("\n\n---\n\n", $texts);
    }

    /**
     * 消息里给模型看的文字；生成中、占位、提示类消息为空
     */
    public static function plainText(WebSocketDialogMsg $msg): string
    {
        if ($msg->bot) {
            if (AgentService::botMsgActive($msg)) {
                return '';
            }
            if ($msg->type === 'longtext') {
                return LongText::read(Base::json2array($msg->getRawOriginal('msg')));
            }
            $text = $msg->type === 'text' ? trim((string)Base::val($msg->msg, 'text')) : '';
            return $text === '...' ? '' : $text;
        }
        return trim(self::stripImages($msg->extractMessageContent()));
    }
}
