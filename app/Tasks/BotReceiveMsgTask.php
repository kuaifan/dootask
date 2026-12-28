<?php

namespace App\Tasks;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Models\UserBot;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Module\AiEmployee\EmployeeReply;
use App\Module\AiTask\TaskWork;
use App\Module\Base;
use App\Module\Doo;
use App\Module\WebhookUrlGuard;
use Carbon\Carbon;
use Exception;
use DB;

/**
 * 机器人消息接收处理任务
 *
 * @package App\Tasks
 */
class BotReceiveMsgTask extends AbstractTask
{
    protected $userid;          // 机器人ID
    protected $msgId;           // 消息ID
    protected $mention;         // 是否提及（机器人被@，不含@所有人）
    protected $mentionOther;    // 是否提及其他人
    protected $client = [];     // 客户端信息（版本、语言、平台）

    /**
     * 构造函数
     * 初始化机器人消息处理任务的相关参数
     *
     * @param int $userid 机器人用户ID
     * @param int $msgId 消息ID
     * @param array $mentions 提及的用户ID数组
     * @param array $client 客户端信息（版本、语言、平台等）
     */
    public function __construct($userid, $msgId, $mentions, $client = [])
    {
        parent::__construct(...func_get_args());
        $this->userid = $userid;
        $this->msgId = $msgId;
        $this->mention = array_intersect([$userid], $mentions) ? 1 : 0;
        $this->mentionOther = array_diff($mentions, [0, $userid]) ? 1 : 0;
        $this->client = is_array($client) ? $client : [];
    }

    /**
     * 任务开始执行
     * 验证机器人用户和消息的有效性，然后处理机器人接收到的消息
     */
    public function start()
    {
        // 判断是否是机器人用户
        $botUser = User::whereUserid($this->userid)->whereBot(1)->first();
        if (empty($botUser)) {
            return;
        }

        // 判断消息是否存在
        $msg = WebSocketDialogMsg::with(['user'])->find($this->msgId);
        if (empty($msg)) {
            return;
        }

        // 标记消息已读
        $msg->readSuccess($botUser->userid);

        // 判断消息是否是机器人发送的则不处理，避免循环
        if (!$msg->user || $msg->user->bot) {
            return;
        }

        // 处理机器人消息
        $this->processMessage($msg, $botUser);
    }

    /**
     * 任务结束回调
     * 当前为空实现，可在此处添加清理逻辑
     */
    public function end()
    {

    }

    /**
     * 处理机器人接收到的消息
     * 根据消息类型和机器人类型执行相应的处理逻辑
     *
     * @param WebSocketDialogMsg $msg 接收到的消息对象
     * @param User $botUser 机器人用户对象
     * @return void
     */
    private function processMessage(WebSocketDialogMsg $msg, User $botUser)
    {
        // 位置消息（仅支持签到机器人）
        if ($msg->type === 'location') {
            if ($botUser->email === 'check-in@bot.system') {
                $content = UserBot::checkinBotQuickMsg('locat-checkin', $msg->userid, $msg->msg);
                if ($content) {
                    WebSocketDialogMsg::sendMsg(null, $msg->dialog_id, 'template', [
                        'type' => 'content',
                        'content' => $content,
                    ], $botUser->userid, false, false, true);    // todo 未能在任务end事件来发送任务
                }
            }
            return;
        }

        // 提取指令
        $sendText = $msg->extractMessageContent();
        $replyText = null;
        if ($msg->reply_id && $replyMsg = WebSocketDialogMsg::find($msg->reply_id)) {
            $replyText = $replyMsg->extractMessageContent();
        }

        // 查询会话
        $dialog = WebSocketDialog::find($msg->dialog_id);
        if (empty($dialog)) {
            return;
        }

        // 没有提取到指令，则不处理；群里只 @ AI 员工没写内容时回一句招呼
        if (empty($sendText) && empty($replyText)) {
            if ($botUser->isAiBot() && $this->mention && $msg->type === 'text') {
                EmployeeReply::greet($msg, $dialog, $botUser);
            }
            return;
        }

        if ($botUser->isAiBot()) {
            // AI 员工：交给它的任务在等回复时先接着做，否则按常规回复
            if (TaskWork::onReply($msg, $dialog, $botUser)) {
                return;
            }
            EmployeeReply::handle($msg, $dialog, $botUser, (string)$sendText, $replyText, (bool)$this->mention, $this->client);
        } else {
            // 推送Webhook
            $this->handleWebhookRequest($sendText, $replyText, $msg, $dialog, $botUser);
        }

        // 如果不是用户对话，则只处理到这里
        if ($dialog->type !== 'user') {
            return;
        }

        // 签到机器人
        if ($botUser->email === 'check-in@bot.system') {
            $content = UserBot::checkinBotQuickMsg($sendText, $msg->userid);
            if ($content) {
                WebSocketDialogMsg::sendMsg(null, $msg->dialog_id, 'template', [
                    'type' => 'content',
                    'content' => $content,
                ], $botUser->userid, false, false, true);    // todo 未能在任务end事件来发送任务
            }
        }

        // 隐私机器人
        if ($botUser->email === 'anon-msg@bot.system') {
            $array = UserBot::anonBotQuickMsg($sendText);
            if ($array) {
                WebSocketDialogMsg::sendMsg(null, $msg->dialog_id, 'template', [
                    'type' => 'content',
                    'title' => $array['title'],
                    'content' => $array['content'],
                ], $botUser->userid, false, false, true);    // todo 未能在任务end事件来发送任务
            }
        }

        // 管理机器人
        if (str_starts_with($sendText, '/')) {
            // 判断是否是机器人管理员
            if ($botUser->email === 'bot-manager@bot.system') {
                $isManager = true;
            } elseif (UserBot::whereBotId($botUser->userid)->whereUserid($msg->userid)->exists()) {
                $isManager = false;
            } else {
                WebSocketDialogMsg::sendMsg(null, $msg->dialog_id, 'template', [
                    'type' => 'content',
                    'content' => "非常抱歉，我不是你的机器人，无法完成你的指令。",
                ], $botUser->userid, false, false, true);    // todo 未能在任务end事件来发送任务
                return;
            }

            // 指令处理
            $array = Base::newTrim(explode(" ", "{$sendText}    "));
            $type = $array[0];
            $data = [];
            $content = "";
            if (!$isManager && in_array($type, ['/list', '/newbot'])) {
                return; // 这些操作仅支持【机器人管理】机器人
            }
            switch ($type) {
                /**
                 * 列表
                 */
                case '/list':
                    $data = User::select([
                        'users.*',
                        'user_bots.clear_day',
                        'user_bots.clear_at',
                        'user_bots.webhook_url',
                        'user_bots.webhook_num'
                    ])
                        ->join('user_bots', 'users.userid', '=', 'user_bots.bot_id')
                        ->where('users.bot', 1)
                        ->where('user_bots.userid', $msg->userid)
                        ->take(50)
                        ->orderByDesc('id')
                        ->get();
                    if ($data->isEmpty()) {
                        $content = "您没有创建机器人。";
                    }
                    break;

                /**
                 * 详情
                 */
                case '/hello':
                case '/info':
                    $botId = $isManager ? $array[1] : $botUser->userid;
                    $data = $this->getBotInfo($botId, $msg->userid);
                    if (!$data) {
                        $content = "机器人不存在。";
                    }
                    break;

                /**
                 * 创建
                 */
                case '/newbot':
                    $res = UserBot::newBot($msg->userid, $array[1]);
                    if (Base::isError($res)) {
                        $content = $res['msg'];
                    } else {
                        $data = $res['data'];
                    }
                    break;

                /**
                 * 修改名字
                 */
                case '/setname':
                    $botId = $isManager ? $array[1] : $botUser->userid;
                    $nameString = $isManager ? $array[2] : $array[1];
                    if (strlen($nameString) < 2 || strlen($nameString) > 20) {
                        $content = "机器人名称由2-20个字符组成。";
                        break;
                    }
                    $data = $this->getBotInfo($botId, $msg->userid);
                    if ($data) {
                        $data->nickname = $nameString;
                        $data->az = Base::getFirstCharter($nameString);
                        $data->pinyin = Base::cn2pinyin($nameString);
                        $data->save();
                    } else {
                        $content = "机器人不存在。";
                    }
                    break;


                /**
                 * 删除
                 */
                case '/deletebot':
                    $botId = $isManager ? $array[1] : $botUser->userid;
                    $data = $this->getBotInfo($botId, $msg->userid);
                    if ($data) {
                        $data->deleteUser('delete bot');
                    } else {
                        $content = "机器人不存在。";
                    }
                    break;

                /**
                 * 获取Token
                 */
                case '/token':
                    $botId = $isManager ? $array[1] : $botUser->userid;
                    $data = $this->getBotInfo($botId, $msg->userid);
                    if ($data) {
                        User::generateToken($data);
                    } else {
                        $content = "机器人不存在。";
                    }
                    break;

                /**
                 * 更新Token
                 */
                case '/revoke':
                    $botId = $isManager ? $array[1] : $botUser->userid;
                    $data = $this->getBotInfo($botId, $msg->userid);
                    if ($data) {
                        $data->encrypt = Base::generatePassword(6);
                        $data->password = Doo::md5s(Base::generatePassword(32), $data->encrypt);
                        $data->save();
                    } else {
                        $content = "机器人不存在。";
                    }
                    break;

                /**
                 * 设置保留消息时间
                 */
                case '/clearday':
                    $botId = $isManager ? $array[1] : $botUser->userid;
                    $clearDay = $isManager ? $array[2] : $array[1];
                    $data = $this->getBotInfo($botId, $msg->userid);
                    if ($data) {
                        $userBot = UserBot::whereBotId($botId)->whereUserid($msg->userid)->first();
                        if ($userBot) {
                            $userBot->clear_day = min(intval($clearDay) ?: 30, 999);
                            $userBot->clear_at = Carbon::now()->addDays($userBot->clear_day);
                            $userBot->save();
                        }
                        $data->clear_day = $userBot->clear_day;
                        $data->clear_at = $userBot->clear_at;   // 这两个参数只是作为输出，所以不保存
                    } else {
                        $content = "机器人不存在。";
                    }
                    break;

                /**
                 * 设置webhook
                 */
                case '/webhook':
                    $botId = $isManager ? $array[1] : $botUser->userid;
                    $webhookUrl = trim((string) ($isManager ? $array[2] : $array[1]));
                    $data = $this->getBotInfo($botId, $msg->userid);
                    if (strlen($webhookUrl) > 255) {
                        $content = "webhook地址最长仅支持255个字符。";
                    } elseif ($data) {
                        $userBot = UserBot::whereBotId($botId)->whereUserid($msg->userid)->first();
                        if ($userBot) {
                            try {
                                if ($webhookUrl !== '') {
                                    $webhookCheck = WebhookUrlGuard::validate($webhookUrl);
                                    if (Base::isError($webhookCheck)) {
                                        $content = $webhookCheck['msg'];
                                        break;
                                    }
                                }
                                $userBot->webhook_url = $webhookUrl;
                                $userBot->webhook_num = 0;
                                $userBot->save();
                            } catch (ApiException $e) {
                                $content = $e->getMessage();
                                break;
                            }
                        }
                        $data->webhook_url = $userBot ? ($userBot->webhook_url ?: '-') : '-';
                        $data->webhook_num = $userBot ? $userBot->webhook_num : 0;   // 这两个参数只是作为输出，所以不保存
                    } else {
                        $content = "机器人不存在。";
                    }
                    break;

                /**
                 * 会话搜索
                 */
                case '/dialog':
                    $botId = $isManager ? $array[1] : $botUser->userid;
                    $nameKey = $isManager ? $array[2] : $array[1];
                    $data = $this->getBotInfo($botId, $msg->userid);
                    if ($data) {
                        $list = DB::table('web_socket_dialog_users as u')
                            ->select(['d.*', 'u.top_at', 'u.last_at', 'u.mark_unread', 'u.silence', 'u.hide', 'u.color', 'u.updated_at as user_at'])
                            ->join('web_socket_dialogs as d', 'u.dialog_id', '=', 'd.id')
                            ->where('u.userid', $data->userid)
                            ->where('d.name', 'LIKE', "%{$nameKey}%")
                            ->whereNull('d.deleted_at')
                            ->orderByDesc('u.top_at')
                            ->orderByDesc('u.last_at')
                            ->take(20)
                            ->get()
                            ->map(function ($item) use ($data) {
                                return WebSocketDialog::synthesizeData($item, $data->userid);
                            })
                            ->all();
                        if (empty($list)) {
                            $content = "没有搜索到相关会话。";
                        } else {
                            $data->list = $list;   // 这个参数只是作为输出，所以不保存
                        }
                    } else {
                        $content = "机器人不存在。";
                    }
                    break;
            }

            // 回复消息
            if ($content) {
                $msgData = [
                    'type' => 'content',
                    'content' => $content,
                ];
            } else {
                $msgData = [
                    'type' => $type,
                    'data' => $data,
                ];
                $msgData['title'] = match ($type) {
                    '/hello' => '您好',
                    '/help' => '帮助指令',
                    '/list' => '我的机器人',
                    '/info' => '机器人信息',
                    '/newbot' => '新建机器人',
                    '/setname' => '设置名称',
                    '/deletebot' => '删除机器人',
                    '/token' => '机器人Token',
                    '/revoke' => '更新Token',
                    '/webhook' => '设置Webhook',
                    '/clearday' => '设置保留消息时间',
                    '/dialog' => '对话列表',
                    '/api' => 'API接口文档',
                    default => '不支持的指令',
                };
                if ($type == '/api') {
                    $msgData['email'] = $botUser->email;
                    $msgData['version'] = Base::getVersion();
                } elseif ($type == '/help') {
                    $msgData['manager'] = $isManager;
                }
            }
            WebSocketDialogMsg::sendMsg(null, $msg->dialog_id, 'template', $msgData, $botUser->userid, false, false, true);    // todo 未能在任务end事件来发送任务
        }
    }

    /**
     * 处理机器人Webhook请求
     * 向用户机器人发送Webhook请求
     *
     * @param string $sendText 发送的文本内容
     * @param string $replyText 回复的文本内容
     * @param WebSocketDialogMsg $msg 消息对象
     * @param WebSocketDialog $dialog 对话对象
     * @param User $botUser 机器人用户对象
     * @return void
     */
    private function handleWebhookRequest($sendText, $replyText, WebSocketDialogMsg $msg, WebSocketDialog $dialog, User $botUser)
    {
        $extras = ['timestamp' => time()];

        try {
            // 用户机器人
            if ($botUser->isUserBot() && str_starts_with($sendText, '/')) {
                // 用户机器人不处理指令类型命令
                return;
            }
            $userBot = UserBot::whereBotId($botUser->userid)->first();
            $webhookTarget = $userBot?->prepareWebhookDispatch(UserBot::WEBHOOK_EVENT_MESSAGE);
            if (!$webhookTarget) {
                return;
            }
        } catch (\Exception $e) {
            WebSocketDialogMsg::sendMsg(null, $msg->dialog_id, 'template', [
                'type' => 'content',
                'content' => $e->getMessage(),
            ], $botUser->userid, false, false, true); // todo 未能在任务end事件来发送任务
            return;
        }

        // 基本请求数据
        $data = [
            'event' => UserBot::WEBHOOK_EVENT_MESSAGE,
            'text' => $sendText,
            'reply_text' => $replyText,
            'token' => User::generateToken($botUser),
            'session_id' => $dialog->session_id,
            'dialog_id' => $dialog->id,
            'dialog_type' => $dialog->type,
            'msg_id' => $msg->id,
            'msg_uid' => $msg->userid,
            'mention' => $this->mention ? 1 : 0,
            'bot_uid' => $botUser->userid,
            'extras' => Base::array2json($extras),
            'version' => Base::getVersion(),
            'timestamp' => time(),
        ];
        // 添加用户信息
        $userInfo = User::find($msg->userid);
        if ($userInfo) {
            $data['msg_user'] = [
                'userid' => $userInfo->userid,
                'email' => $userInfo->email,
                'nickname' => $userInfo->nickname,
                'profession' => $userInfo->profession,
                'lang' => $userInfo->lang,
                'token' => User::generateTokenNoDevice($userInfo, now()->addHour()),
            ];
        }

        $result = $userBot->dispatchWebhook(UserBot::WEBHOOK_EVENT_MESSAGE, $data, 30, null, $webhookTarget);

        if ($result && isset($result['data'])) {
            $responseData = Base::json2array($result['data']);
            if (($responseData['code'] ?? 0) === 200 && !empty($responseData['message'])) {
                WebSocketDialogMsg::sendMsg(null, $msg->dialog_id, 'text', [
                    'text' => $responseData['message']
                ], $botUser->userid, false, false, true);
            }
        }
    }

    /**
     * 获取机器人信息
     * 根据机器人ID和用户ID获取机器人的详细信息，包括清理设置和webhook配置
     *
     * @param int $botId 机器人ID
     * @param int $userid 用户ID
     * @return User|null 机器人用户对象，如果不存在则返回null
     */
    private function getBotInfo($botId, $userid)
    {
        $botId = intval($botId);
        $userid = intval($userid);
        if ($botId > 0) {
            return User::select([
                'users.*',
                'user_bots.clear_day',
                'user_bots.clear_at',
                'user_bots.webhook_url',
                'user_bots.webhook_num'
            ])
                ->join('user_bots', 'users.userid', '=', 'user_bots.bot_id')
                ->where('users.bot', 1)
                ->where('user_bots.bot_id', $botId)
                ->where('user_bots.userid', $userid)
                ->first();
        }
        return null;
    }
}
