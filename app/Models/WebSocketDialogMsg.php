<?php

namespace App\Models;

use Cache;
use Carbon\Carbon;
use App\Module\Base;
use App\Module\Doo;
use App\Module\Image;
use App\Module\MsgTool;
use App\Module\RemoteImageFetcher;
use App\Tasks\PushTask;
use App\Models\ProjectTaskRelation;
use App\Exceptions\ApiException;
use App\Tasks\WebSocketDialogMsgTask;
use App\Services\MessageAttachmentService;
use Hhxsv5\LaravelS\Swoole\Task\Task;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * App\Models\WebSocketDialogMsg
 *
 * @property int $id
 * @property int|null $dialog_id 对话ID
 * @property string|null $dialog_type 对话类型
 * @property int|null $session_id 会话ID
 * @property int|null $userid 发送会员ID
 * @property string|null $type 消息类型
 * @property string|null $mtype 消息类型（用于搜索）
 * @property array|mixed $msg 详细消息
 * @property array|mixed $emoji emoji回复
 * @property string|null $key 搜索关键词
 * @property int|null $read 已阅数量
 * @property int|null $send 发送数量
 * @property int|null $tag 标注会员ID
 * @property int|null $todo 设为待办会员ID
 * @property int|null $link 是否存在链接
 * @property int|null $modify 是否编辑
 * @property int|null $bot 是否机器人的消息
 * @property int|null $reply_num 有多少条回复
 * @property int|null $reply_id 回复ID
 * @property int|null $forward_id 转发ID
 * @property int|null $forward_num 被转发多少次
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property \Illuminate\Support\Carbon|null $deleted_at
 * @property-read int|mixed $percentage
 * @property-read \App\Models\User|null $user
 * @property-read \App\Models\WebSocketDialog|null $webSocketDialog
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg accessibleByUser(int $userid)
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelAppend()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelHidden()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel change($array)
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel getKeyValue()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg newModelQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg newQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg onlyTrashed()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg query()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel remove()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel saveOrIgnore()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg searchByKeyword(string $keyword)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereBot($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereCreatedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereDeletedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereDialogId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereDialogType($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereEmoji($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereForwardId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereForwardNum($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereKey($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereLink($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereModify($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereMsg($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereMtype($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereRead($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereReplyId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereReplyNum($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereSend($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereSessionId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereTag($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereTodo($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereType($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereUpdatedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg whereUserid($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg withTrashed()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogMsg withoutTrashed()
 * @mixin \Eloquent
 */
class WebSocketDialogMsg extends AbstractModel
{
    use SoftDeletes;

    protected $appends = [
        'percentage',
    ];

    protected $hidden = [
        'key',
        'updated_at',
    ];

    /**
     * @return \Illuminate\Database\Eloquent\Relations\HasOne
     */
    public function webSocketDialog(): \Illuminate\Database\Eloquent\Relations\HasOne
    {
        return $this->hasOne(WebSocketDialog::class, 'id', 'dialog_id');
    }

    /**
     * @return \Illuminate\Database\Eloquent\Relations\HasOne
     */
    public function user(): \Illuminate\Database\Eloquent\Relations\HasOne
    {
        return $this->hasOne(User::class, 'userid', 'userid');
    }

    /**
     * 按关键词搜索消息（Scope）
     * 搜索 key 字段（消息的可搜索内容）
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param string $keyword 搜索关键词
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeSearchByKeyword($query, string $keyword)
    {
        return $query->where('key', 'like', "%{$keyword}%");
    }

    /**
     * 筛选用户可访问的对话消息（Scope）
     * 通过 web_socket_dialog_users 表验证用户对对话的访问权限
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $userid 用户ID
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeAccessibleByUser($query, int $userid)
    {
        return $query->whereIn('dialog_id', function ($subQuery) use ($userid) {
            $subQuery->select('dialog_id')
                ->from('web_socket_dialog_users')
                ->where('userid', $userid);
        });
    }

    /**
     * 阅读占比
     * @return int|mixed
     */
    public function getPercentageAttribute()
    {
        if (!isset($this->appendattrs['percentage'])) {
            if ($this->read > $this->send || empty($this->send)) {
                $this->appendattrs['percentage'] = 100;
            } else {
                $this->appendattrs['percentage'] = intval($this->read / $this->send * 100);
            }
        }
        return $this->appendattrs['percentage'];
    }

    /**
     * 消息格式化
     * @param $value
     * @return array|mixed
     */
    public function getMsgAttribute($value)
    {
        if (is_array($value)) {
            return $value;
        }
        $value = $this->formatDataMsg($this->type, $value);
        if (isset($value['reply_data'])) {
            $value['reply_data']['msg'] = $this->formatDataMsg($value['reply_data']['type'], $value['reply_data']['msg']);
        }
        return $value;
    }

    /**
     * emoji回复格式化
     * @param $value
     * @return array|mixed
     */
    public function getEmojiAttribute($value)
    {
        if (is_array($value)) {
            return $value;
        }
        return Base::json2array($value);
    }

    /**
     * 处理消息数据
     * @param $type
     * @param $msg
     * @return mixed
     */
    private function formatDataMsg($type, $msg)
    {
        if (!is_array($msg)) {
            $msg = Base::json2array($msg);
        }
        switch ($type) {
            case 'file':
                $msg['type'] = in_array($msg['ext'], ['jpg', 'jpeg', 'webp', 'png', 'gif']) ? 'img' : 'file';
                $msg['path'] = Base::fillUrl($msg['path']);
                $msg['thumb'] = Base::fillUrl($msg['thumb'] ?: Base::extIcon($msg['ext']));
                break;

            case 'record':
                $msg['path'] = Base::fillUrl($msg['path']);
                $textUserid = is_array($msg['text_userid']) ? $msg['text_userid'] : [];
                if (isset($msg['text_userid'])) {
                    unset($msg['text_userid']);
                }
                if ($msg['text'] && !in_array(Doo::userId(), $textUserid)) {
                    $msg['text'] = "";
                }
                break;

            case 'location':
                $msg['thumb'] = Base::fillUrl($msg['thumb'] ?: "images/other/location.jpg");
                break;

            case 'template':
                if (!empty($msg['data']['thumb'])) {
                    $msg['data']['thumb']['url'] = Base::fillUrl($msg['data']['thumb']['url']);
                }
                break;
        }
        return $msg;
    }

    /**
     * 标记已送达 同时 告诉发送人已送达
     * @param $userid
     * @return bool
     */
    public function readSuccess($userid)
    {
        if (empty($userid)) {
            return false;
        }
        self::transaction(function() use ($userid) {
            $msgRead = WebSocketDialogMsgRead::whereMsgId($this->id)->whereUserid($userid)->lockForUpdate()->first();
            if (empty($msgRead)) {
                $msgRead = WebSocketDialogMsgRead::createInstance([
                    'dialog_id' => $this->dialog_id,
                    'msg_id' => $this->id,
                    'userid' => $userid,
                    'after' => 1,
                ]);
                if ($msgRead->saveOrIgnore()) {
                    $this->send = WebSocketDialogMsgRead::whereMsgId($this->id)->count();
                    $this->save();
                } else {
                    return;
                }
            }
            if (!$msgRead->read_at) {
                $msgRead->read_at = Carbon::now();
                $msgRead->save();
                //
                $row = self::incrementRead($this->id);
                PushTask::push([
                    'userid' => $row->userid,
                    'msg' => [
                        'type' => 'dialog',
                        'mode' => 'readed',
                        'data' => [
                            'id' => $row->id,
                            'read' => $row->read,
                            'percentage' => $row->percentage,
                        ],
                    ]
                ]);
            }
        });
        return true;
    }

    /**
     * 增加已读数量
     * @param $msgId
     * @return self
     */
    private static function incrementRead($msgId)
    {
        return self::transaction(function () use ($msgId) {
            $model = WebSocketDialogMsg::lockForUpdate()->find($msgId);
            if (!$model) {
                throw new \Exception('记录不存在');
            }

            $model->increment('read');
            return WebSocketDialogMsg::find($msgId);
        });
    }

    /**
     * emoji回复
     * @param $symbol
     * @param int $sender       发送的会员ID
     * @return mixed
     */
    public function emojiMsg($symbol, $sender)
    {
        $exist = false;
        $array = $this->emoji;
        foreach ($array as $index => &$item) {
            if ($item['symbol'] === $symbol) {
                if (in_array($sender, $item['userids'])) {
                    // 已存在 去除
                    $item['userids'] = array_values(array_diff($item['userids'], [$sender]));
                    if (empty($item['userids'])) {
                        unset($array[$index]);
                        $array = array_values($array);
                    }
                } else {
                    // 未存在 添加
                    array_unshift($item['userids'], $sender);
                }
                $exist = true;
                break;
            }
        }
        if (!$exist) {
            array_unshift($array, [
                'symbol' => $symbol,
                'userids' => [$sender]
            ]);
        }
        //
        $this->emoji = Base::array2json($array);
        $this->save();
        $resData = [
            'id' => $this->id,
            'emoji' => $array,
        ];
        //
        $dialog = WebSocketDialog::find($this->dialog_id);
        if ($dialog) {
            $dialog->pushMsg('update', $resData);
            WebSocketDialogUser::whereDialogId($dialog->id)->change([
                'updated_at' => Carbon::now()->toDateTimeString('millisecond'),
            ]);
        }
        //
        return Base::retSuccess('success', $resData);
    }

    /**
     * 待办状态：是否全部完成及完成、未完成人数
     * @param bool $noCache 是否禁止缓存
     * @return array{todo_done: int, todo_done_num: int, todo_undone_num: int} todo_done：1=已完成 0=未完成
     */
    public function todoState(?bool $noCache = false): array
    {
        if ($noCache) {
            Cache::forget('todo_state_' . $this->id);
        }
        if ($this->todo <= 0) {
            return ['todo_done' => 1, 'todo_done_num' => 0, 'todo_undone_num' => 0];
        }
        return Cache::remember('todo_state_' . $this->id, Carbon::now()->addDays(), function () {
            $count = WebSocketDialogMsgTodo::whereMsgId($this->id)->selectRaw('count(*) as total, count(done_at) as done')->first();
            $done = intval($count?->done);
            $undone = intval($count?->total) - $done;
            return ['todo_done' => $undone > 0 ? 0 : 1, 'todo_done_num' => $done, 'todo_undone_num' => $undone];
        });
    }

    /**
     * 标注、取消标注
     * @param int $sender       标注的会员ID
     * @return mixed
     */
    public function toggleTagMsg($sender)
    {
        if (in_array($this->type, ['tag', 'todo', 'notice'])) {
            return Base::retError('此消息不支持标注');
        }
        $before = $this->tag;
        $this->tag = $before ? 0 : $sender;
        $this->save();
        $resData = [
            'id' => $this->id,
            'tag' => $this->tag,
        ];
        //
        $data = [
            'update' => $resData
        ];
        $res = self::sendMsg(null, $this->dialog_id, 'tag', [
            'action' => $this->tag ? 'add' : 'remove',
            'data' => [
                'id' => $this->id,
                'type' => $this->type,
                'msg' => $this->quoteTextMsg(),
            ]
        ], $sender);
        if (Base::isSuccess($res)) {
            $data['add'] = $res['data'];
            $dialog = WebSocketDialog::find($this->dialog_id);
            $dialog->pushMsg('update', $resData);
        } else {
            $this->tag = $before;
            $this->save();
        }
        //
        return Base::retSuccess($this->tag ? '标注成功' : '取消成功', $data);
    }

    /**
     * 设待办、取消待办
     * @param int $sender       设待办的会员ID
     * @param array $userids    设置给指定会员
     * @return mixed
     */
    public function toggleTodoMsg($sender, $userids = [], $remindAt = false)
    {
        if (in_array($this->type, ['tag', 'todo', 'notice'])) {
            return Base::retError('此消息不支持设待办');
        }
        $dialog = WebSocketDialog::find($this->dialog_id);
        $current = WebSocketDialogMsgTodo::whereMsgId($this->id)->pluck('userid')->toArray();
        $cancel = array_diff($current, $userids);
        $setup = array_diff($userids, $current);
        // 待办操作权限管控（系统开关：禁止其他人员设置/取消待办）
        if (Base::settingFind('system', 'todo_set_permission') === 'close') {
            $affected = array_unique(array_merge($cancel, $setup)); // 本次真正影响到的用户
            $others = array_diff($affected, [$sender]);             // 排除"自己"
            if ($others && !$dialog->checkTodoOwnerPermission($sender)) {
                return Base::retError('仅群主、项目/任务负责人或系统管理员可设置或取消他人待办');
            }
        }
        //
        $this->todo = $setup || count($current) > count($cancel) ? $sender : 0;
        $this->save();
        //
        $addData = [];
        if ($cancel) {
            $res = self::sendMsg(null, $this->dialog_id, 'todo', [
                'action' => 'remove',
                'data' => [
                    'id' => $this->id,
                    'type' => $this->type,
                    'msg' => $this->quoteTextMsg(),
                    'userids' => implode(",", $cancel),
                ]
            ], $sender);
            if (Base::isSuccess($res)) {
                $addData[] = $res['data'];
                WebSocketDialogMsgTodo::whereMsgId($this->id)->whereIn('userid', $cancel)->delete();
            }
        }
        if ($setup) {
            $res = self::sendMsg(null, $this->dialog_id, 'todo', [
                'action' => 'add',
                'data' => [
                    'id' => $this->id,
                    'type' => $this->type,
                    'msg' => $this->quoteTextMsg(),
                    'userids' => implode(",", $setup),
                ]
            ], $sender);
            if (Base::isSuccess($res)) {
                $addData[] = $res['data'];
                $useridList = $dialog->dialogUser->pluck('userid')->toArray();
                foreach ($setup as $userid) {
                    if (!in_array($userid, $useridList)) {
                        continue;
                    }
                    WebSocketDialogMsgTodo::createInstance([
                        'dialog_id' => $this->dialog_id,
                        'msg_id' => $this->id,
                        'userid' => $userid,
                    ])->saveOrIgnore();
                }
            }
        }
        //
        $upData = [
            'id' => $this->id,
            'todo' => $this->todo,
            ...$this->todoState(true),
            'dialog_id' => $this->dialog_id,
        ];
        $dialog->pushMsg('update', $upData);
        //
        // 提醒时间：仅当调用方显式传入时处理（false=不传则不动既有提醒）
        if ($remindAt !== false) {
            $this->setTodoRemind($userids, $remindAt ?: null);
        }
        //
        return Base::retSuccess($this->todo ? '设置成功' : '取消成功', [
            'add' => $addData,
            'update' => $upData,
        ]);
    }

    /**
     * 设置/取消本消息指定成员待办的提醒时间（纯数据，无推送）。
     * 改动会把 reminded_at 重置为 null，使其可再次到点提醒。
     *
     * @param array       $userids  目标成员
     * @param string|null $remindAt 提醒时间字符串；null/空 表示取消提醒
     * @return int 受影响行数
     */
    public function setTodoRemind(array $userids, $remindAt = null)
    {
        $userids = array_values(array_filter(array_map('intval', $userids)));
        if (empty($userids)) {
            return 0;
        }
        return WebSocketDialogMsgTodo::whereMsgId($this->id)
            ->whereIn('userid', $userids)
            ->update([
                'remind_at' => $remindAt ?: null,
                'reminded_at' => null,
            ]);
    }

    /**
     * 转发消息
     * @param array|int $dialogids
     * @param array|int $userids
     * @param User $user                发送的会员
     * @param int $showSource           是否显示原发送者信息
     * @param string $leaveMessage      转发留言
     * @return mixed
     */
    /**
     * 收集目标对话
     * @param array|int $userids    转发给的成员ID
     * @param array|int $dialogids  转发给的对话ID
     * @param User $user            当前用户
     * @return array
     */
    private static function collectTargetDialogs($userids, $dialogids, $user)
    {
        $dialogs = [];
        if ($dialogids) {
            if (!is_array($dialogids)) {
                $dialogids = [$dialogids];
            }
            foreach ($dialogids as $dialogid) {
                $dialogid = intval($dialogid);
                if (isset($dialogs[$dialogid])) {
                    continue;
                }
                $dialog = WebSocketDialog::checkDialog($dialogid);
                $dialogs[$dialog->id] = $dialog;
            }
        }
        if ($userids) {
            if (!is_array($userids)) {
                $userids = [$userids];
            }
            foreach ($userids as $userid) {
                if (!User::whereUserid($userid)->exists()) {
                    continue;
                }
                $dialog = WebSocketDialog::checkUserDialog($user, $userid);
                if ($dialog && !isset($dialogs[$dialog->id])) {
                    $dialogs[$dialog->id] = $dialog;
                }
            }
        }
        return $dialogs;
    }

    /**
     * 不支持转发的消息类型
     */
    public static $unforwardableTypes = ['tag', 'top', 'todo', 'notice', 'word-chain', 'vote', 'template'];

    public function forwardMsg($dialogids, $userids, $user, $showSource = 1, $leaveMessage = '')
    {
        return AbstractModel::transaction(function () use ($dialogids, $user, $userids, $showSource, $leaveMessage) {
            if (in_array($this->type, self::$unforwardableTypes)) {
                throw new ApiException('此类型消息不支持转发');
            }
            $safeLeaveMessage = MsgTool::formatLeaveMessage($leaveMessage);
            $msgData = Base::json2array($this->getRawOriginal('msg'));
            $forwardData = is_array($msgData['forward_data'] ?? null) ? $msgData['forward_data'] : [];
            $forwardId = ($forwardData['id'] ?? 0) ?: $this->id;
            $forwardUserid = ($forwardData['userid'] ?? 0) ?: $this->userid;
            if (($forwardData['show'] ?? null) === 0) {
                // 如果上一条消息不显示原发送者信息，则转发的消息原始数据为当前消息
                $forwardId = $this->id;
                $forwardUserid = $this->userid;
            }
            $msgData['forward_data'] = [
                'id' => $forwardId,                 // 转发的消息ID（原始）
                'userid' => $forwardUserid,         // 转发的消息会员ID（原始）
                'parent_id' => $this->id,           // 转发的消息ID
                'parent_userid' => $this->userid,   // 转发的消息会员ID
                'show' => $showSource,              // 是否显示原发送者信息
                'leave' => $safeLeaveMessage !== '' ? 1 : 0,   // 是否留言（用于判断是否发给AI）
            ];
            $msgs = [];
            $dialogs = self::collectTargetDialogs($userids, $dialogids, $user);
            foreach ($dialogs as $dialog) {
                $res = self::sendMsg('forward-' . $forwardId, $dialog->id, $this->type, $msgData, $user->userid);
                if (Base::isSuccess($res)) {
                    $msgs[] = $res['data'];
                }
                if ($safeLeaveMessage !== '') {
                    $action = ($dialog->isAiDialog() && !empty($res['data']['id'])) ? "reply-{$res['data']['id']}" : null;
                    $res = self::sendMsg($action, $dialog->id, 'text', ['text' => $safeLeaveMessage], $user->userid);
                    if (Base::isSuccess($res)) {
                        $msgs[] = $res['data'];
                    }
                }
            }
            if (count($msgs) > 0) {
                $this->increment('forward_num', count($msgs));
            }
            return Base::retSuccess('转发成功', [
                'msgs' => $msgs
            ]);
        });
    }

    /**
     * 合并转发消息
     * @param array $msgIds             消息ID数组
     * @param array|int $dialogids      转发给的对话ID
     * @param array|int $userids        转发给的成员ID
     * @param User $user                当前用户
     * @param int $showSource           是否显示原发送者信息
     * @param string $leaveMessage      转发留言
     * @return array
     */
    public static function mergeForwardMsg($msgIds, $dialogids, $userids, $user, $showSource = 1, $leaveMessage = '')
    {
        return AbstractModel::transaction(function () use ($msgIds, $dialogids, $userids, $user, $showSource, $leaveMessage) {
            // 查询并验证所有消息
            $msgs = self::whereIn('id', $msgIds)->orderBy('created_at')->get();
            if ($msgs->isEmpty()) {
                throw new ApiException('消息不存在或已被删除');
            }
            // 验证所有消息属于同一对话
            $dialogId = $msgs->first()->dialog_id;
            if ($msgs->pluck('dialog_id')->unique()->count() > 1) {
                throw new ApiException('只能合并转发同一对话的消息');
            }
            WebSocketDialog::checkDialog($dialogId);
            // 过滤不支持转发的消息类型
            $msgs = $msgs->filter(function ($msg) {
                return !in_array($msg->type, self::$unforwardableTypes);
            });
            if ($msgs->isEmpty()) {
                throw new ApiException('所选消息均不支持转发');
            }
            $safeLeaveMessage = MsgTool::formatLeaveMessage($leaveMessage);
            // 收集发送者信息
            $senderIds = $msgs->pluck('userid')->unique()->values()->toArray();
            $senderNames = array_values(User::nicknameMap(array_slice($senderIds, 0, 2)));
            // 组装预览列表（前4条，精简字段）
            $msgIds = $msgs->pluck('id')->toArray();
            $preview = [];
            foreach ($msgs->take(4) as $msg) {
                $preview[] = [
                    'userid' => $msg->userid,
                    'type' => $msg->type,
                    'msg' => self::buildPreviewMsg($msg->type, Base::json2array($msg->getRawOriginal('msg'))),
                ];
            }
            // 构建合并转发消息体
            $msgData = [
                'sender_names' => $senderNames,
                'sender_total' => count($senderIds),
                'msg_ids' => $msgIds,
                'preview' => $preview,
                'count' => count($msgIds),
                'forward_data' => [
                    'show' => $showSource,
                    'leave' => $safeLeaveMessage !== '' ? 1 : 0,
                ],
            ];
            $dialogs = self::collectTargetDialogs($userids, $dialogids, $user);
            // 发送到每个目标对话
            $result = [];
            foreach ($dialogs as $dialog) {
                $res = self::sendMsg(null, $dialog->id, 'merge-forward', $msgData, $user->userid);
                if (Base::isSuccess($res)) {
                    $result[] = $res['data'];
                }
                if ($safeLeaveMessage !== '') {
                    $res = self::sendMsg(null, $dialog->id, 'text', ['text' => $safeLeaveMessage], $user->userid);
                    if (Base::isSuccess($res)) {
                        $result[] = $res['data'];
                    }
                }
            }
            return Base::retSuccess('转发成功', [
                'msgs' => $result
            ]);
        });
    }

    /**
     * 构建预览消息（精简字段）
     * @param string $type
     * @param array $msg
     * @return array
     */
    private static function buildPreviewMsg($type, $msg)
    {
        switch ($type) {
            case 'text':
                return ['text' => $msg['text'] ?? ''];
            case 'file':
                return ['name' => $msg['name'] ?? '', 'ext' => $msg['ext'] ?? ''];
            case 'location':
                return ['title' => $msg['title'] ?? ''];
            default:
                return [];
        }
    }

    /**
     * 删除消息
     * @param array|int $ids
     * @return void
     */
    public static function deleteMsgs($ids) {
        $ids = Base::arrayRetainInt(is_array($ids) ? $ids : [$ids], true);
        AbstractModel::transaction(function() use ($ids) {
            $dialogIds = WebSocketDialogMsg::select('dialog_id')->whereIn("id", $ids)->distinct()->get()->pluck('dialog_id');
            $replyIds = WebSocketDialogMsg::select('reply_id')->whereIn("id", $ids)->distinct()->get()->pluck('reply_id');
            //
            WebSocketDialogMsgRead::whereIn('msg_id', $ids)->whereNull('read_at')->delete();    // 未阅读记录不需要软删除，直接删除即可
            WebSocketDialogMsgTodo::whereIn('msg_id', $ids)->delete();
            self::whereIn('id', $ids)->delete();
            //
            foreach ($dialogIds as $dialogId) {
                WebSocketDialogUser::updateMsgLastAt($dialogId);
            }
            foreach ($replyIds as $id) {
                self::whereId($id)->update(['reply_num' => self::whereReplyId($id)->count()]);
            }
        });
    }

    /**
     * 撤回消息
     * @return void
     */
    public function withdrawMsg()
    {
        AbstractModel::transaction(function() {
            $deleteRead = WebSocketDialogMsgRead::whereMsgId($this->id)->whereNull('read_at')->delete();    // 未阅读记录不需要软删除，直接删除即可
            $this->delete();
            //
            if ($this->reply_id > 0) {
                self::whereId($this->reply_id)->decrement('reply_num');
            }
            //
            $dialogData = $this->webSocketDialog;
            if ($dialogData) {
                foreach ($dialogData->dialogUser as $dialogUser) {
                    $dialogUser->updated_at = Carbon::now();
                    $dialogUser->save();
                }
                $userids = $dialogData->dialogUser->pluck('userid')->toArray();
                PushTask::push([
                    'userid' => $userids,
                    'msg' => [
                        'type' => 'dialog',
                        'mode' => 'delete',
                        'data' => [
                            'id' => $this->id,
                            'dialog_id' => $this->dialog_id,
                            'last_msg' => WebSocketDialogUser::updateMsgLastAt($this->dialog_id),
                            'update_read' => $deleteRead ? 1 : 0
                        ],
                    ]
                ]);
            }
            //
            WebSocketDialogMsgTodo::whereMsgId($this->id)->delete();
        });
    }

    /**
     * 预览消息
     * @param WebSocketDialogMsg|array $data    消息数据
     * @param bool $preserveHtml                保留html格式
     * @return string
     */
    public static function previewMsg($data, $preserveHtml = false)
    {
        if ($data instanceof WebSocketDialogMsg) {
            $data = [
                'type' => $data->type,
                'msg' => $data->msg,
            ];
        }
        if (!is_array($data)) {
            return '';
        }

        switch ($data['type']) {
            case 'text':
                return self::previewTextMsg($data['msg'], $preserveHtml);

            case 'longtext':
                return $data['msg']['desc'] ? Base::cutStr($data['msg']['desc'], 50) : ("[" . Doo::translate("长文本") . "]");

            case 'vote':
                $action = Doo::translate("投票");
                return "[{$action}] " . self::previewTextMsg($data['msg'], $preserveHtml);

            case 'word-chain':
                $action = Doo::translate("接龙");
                return "[{$action}] " . self::previewTextMsg($data['msg'], $preserveHtml);

            case 'record':
                $action = Doo::translate("语音");
                return "[{$action}]";

            case 'location':
                $action = Doo::translate("位置");
                return "[{$action}] " . Base::cutStr($data['msg']['title'], 50);

            case 'meeting':
                $action = Doo::translate("会议");
                return "[{$action}] " . Base::cutStr($data['msg']['name'], 50);

            case 'file':
                return self::previewFileMsg($data['msg']);

            case 'tag':
                $action = Doo::translate($data['msg']['action'] === 'remove' ? '取消标注' : '标注');
                return "[{$action}] " . self::previewMsg($data['msg']['data']);

            case 'top':
                $action = Doo::translate($data['msg']['action'] === 'remove' ? '取消置顶' : '置顶');
                return "[{$action}] " . self::previewMsg($data['msg']['data']);

            case 'todo':
                $action = Doo::translate($data['msg']['action'] === 'remove' ? '取消待办' : ($data['msg']['action'] === 'done' ? '完成' : '设待办'));
                return "[{$action}] " . self::previewMsg($data['msg']['data']);

            case 'notice':
                return Base::cutStr(self::presetText($data['msg']['notice'] ?? '', $data['msg']['args'] ?? [], ($data['msg']['source'] ?? '') === 'api'), 50);

            case 'template':
                return self::previewTemplateMsg($data['msg']);

            case 'merge-forward':
                return "[" . Doo::translate("聊天记录") . "]";

            case 'preview':
                return $data['msg']['preview'];

            default:
                $action = Doo::translate("未知的消息");
                return "[{$action}]";
        }
    }

    /**
     * 返回文本预览消息
     * @param array $msgData
     * @param bool $preserveHtml    保留html格式
     * @return string|string[]|null
     */
    public static function previewTextMsg($msgData, $preserveHtml = false)
    {
        // AI 回复生成中：正文里还只有过程（思考、工具行），显示运行状态
        $aiStatus = $msgData['ai']['status'] ?? '';
        if (in_array($aiStatus, ['queued', 'running', 'waiting_confirm'], true)) {
            return Doo::translate($aiStatus === 'waiting_confirm' ? '等待确认' : '正在处理...');
        }
        $text = $msgData['text'] ?? '';
        // 没出字就结束（停止）：正文仍是占位符
        if ($aiStatus !== '' && $text === '...') {
            if ($aiStatus === 'error') {
                return Base::cutStr(Doo::translate(($msgData['ai']['error'] ?? '') ?: '运行失败'), 50);
            }
            return $aiStatus === 'cancelled' ? Doo::translate('已停止') : '';
        }
        if (!$text) return '';
        if ($msgData['type'] === 'md') {
            $text = preg_replace('/^>\s*<tool-use>[^<]*<\/tool-use>\s*$/m', '', $text);
            $text = preg_replace('/<\/?tool-use[^>]*>/', '', $text);
            $text = preg_replace("/:::\s*reasoning[\s\S]*?:::/", "", $text);
            if (preg_match('/:::\s*reasoning\s+/', $text)) {
                return Doo::translate('思考中...');
            }
            $title = '';
            if (preg_match('/^#{1,2}\s+(.+)/m', $text, $matches)) {
                $title = trim($matches[1]);
            }
            if ($title) {
                $text = $title;
            } else {
                $text = Base::markdown2html($text);
            }
        }
        $text = preg_replace("/<img\s+class=\"emoticon\"[^>]*?alt=\"(\S+)\"[^>]*?>/", "[$1]", $text);
        $text = preg_replace("/<img\s+class=\"emoticon\"[^>]*?>/", "[" . Doo::translate('动画表情') . "]", $text);
        $text = preg_replace("/<img\s+class=\"browse\"[^>]*?>/", "[" . Doo::translate('图片') . "]", $text);
        if (!$preserveHtml) {
            $text = str_replace("</p><p>", "</p> <p>", $text);
            $text = strip_tags($text);
            $text = str_replace(["&nbsp;", "&quot;", "&amp;", "&lt;", "&gt;"], [" ", '"', "&", "<", ">"], $text);
            $text = preg_replace("/\s+/", " ", $text);
            $text = Base::cutStr($text, 50);
        }
        return $text;
    }

    /**
     * 预览文件消息
     * @param $msg
     * @return string
     */
    private static function previewFileMsg($msg)
    {
        if ($msg['type'] == 'img') {
            $action = Doo::translate("图片");
            return "[{$action}]";
        } elseif ($msg['ext'] == 'mp4') {
            $action = Doo::translate("视频");
            return "[{$action}]";
        }
        $action = Doo::translate("文件");
        return "[{$action}] " . Base::cutStr($msg['name'], 50);
    }

    /**
     * 预览模板消息
     * @param $msg
     * @return string
     */
    private static function previewTemplateMsg($msg)
    {
        if (!empty($msg['title_raw'])) {
            return $msg['title_raw'];
        }
        $title = self::presetText($msg['title'] ?? '', $msg['title_args'] ?? [], ($msg['source'] ?? '') === 'api');
        if ($msg['type'] === 'task_list' && count($msg['list']) === 1) {
            return $title . ": " . Base::cutStr($msg['list'][0]['name'], 50);
        }
        if ($title !== '') {
            return $title;
        }
        if ($msg['type'] === 'content' && $line = self::templateLine($msg)) {
            $names = array_map(fn($item) => '@' . ($item['nickname'] ?? ''), is_array($msg['mentions'] ?? null) ? $msg['mentions'] : []);
            return Base::cutStr(implode(' ', [...$names, $line]), 50);
        }
        return Doo::translate('未知的消息');
    }

    /**
     * 模板消息要 @ 的人（msg.mentions），客户端显示在第一段开头，msgJoinGroup 据此提醒
     * @param int[] $userids
     * @return array [{userid, nickname}]
     */
    public static function templateMentions(array $userids): array
    {
        $names = User::nicknameMap($userids);
        return array_values(array_map(fn($userid) => ['userid' => intval($userid), 'nickname' => (string)($names[$userid] ?? $userid)], $userids));
    }

    /**
     * 模板消息「通用文字」的第一段
     * - content 为字符串，或 {content, args, language} 及其数组；language 为 false 时不翻译
     * - 要 @ 的人在 msg.mentions（[{userid, nickname}]），预览时放在前面
     * @param array $msg
     * @return string
     */
    private static function templateLine($msg): string
    {
        $item = is_array($msg['content'] ?? null) && array_is_list($msg['content']) ? ($msg['content'][0] ?? null) : ($msg['content'] ?? null);
        $item = is_string($item) ? ['content' => $item] : (is_array($item) ? $item : []);
        return self::presetText($item['content'] ?? '', $item['args'] ?? [], ($item['language'] ?? true) === false || ($msg['source'] ?? '') === 'api');
    }

    /**
     * 系统预设文字（同前端 dialog/preset-text.ts）：存中文原文，动态值在 args 里依次代入 (*)
     * - 先代入再整句翻译，语言包按 (%T1)/(%M1) 匹配，(%M) 的参数也会翻译
     * - 接口发来的（source 为 api）或 language 为 false 的不翻译
     * @param mixed $text
     * @param mixed $args
     * @param bool $raw 不翻译
     * @return string
     */
    private static function presetText($text, $args, bool $raw): string
    {
        $text = is_string($text) ? $text : '';
        foreach (is_array($args) ? $args : [] as $arg) {
            $pos = strpos($text, '(*)');
            if ($pos === false) {
                break;
            }
            $text = substr_replace($text, is_string($arg) || is_numeric($arg) ? (string)$arg : '', $pos, 3);
        }
        return $raw || $text === '' ? $text : Doo::translate($text);
    }

    /**
     * 生成关键词并保存
     * @param string $key
     * @return void
     */
    public function generateKeyAndSave($key = ''): void
    {
        if (empty($key)) {
            $key = '';
            switch ($this->type) {
                case 'text':
                    if (preg_match("/<span[^>]*?data-quick-key=([\"'])([^\"']+?)\\1[^>]*?>/i", $this->msg['text'])) {
                        break;
                    }
                    $key = $this->msg['text'];
                    if (($this->msg['type'] ?? '') === 'md') {
                        $key = preg_replace("/:::\s*reasoning[\s\S]*?:::/", "", $key);
                        $key = Base::markdown2html($key);
                    }
                    $key = strip_tags($key);
                    break;

                case 'vote':
                case 'word-chain':
                    $key = strip_tags($this->msg['text']);
                    break;

                case 'file':
                    $key = $this->msg['name'];
                    $key = preg_replace("/^(image|\d+)\.(png|jpg|jpeg|webp|gif)$/i", "", $key);
                    $key = preg_replace("/^LongText-(.*?)/i", "", $key);
                    break;

                case 'meeting':
                    $key = $this->msg['name'];
                    break;
            }
        }
        $this->key = self::filterEscape($key);
        $this->save();
    }

    /**
     * 过滤转义
     * @param $content
     * @return string
     */
    public static function filterEscape($content)
    {
        $content = str_replace(["&quot;", "&amp;", "&lt;", "&gt;"], "", $content);
        $content = str_replace(["\r", "\n", "\t", "&nbsp;"], " ", $content);
        $content = preg_replace("/^\/[A-Za-z]+/", " ", $content);
        $content = preg_replace("/\s+/", " ", $content);
        return trim($content);
    }

    /**
     * 返回引用消息（如果是文本只取预览）
     * @return array|mixed
     */
    public function quoteTextMsg()
    {
        $msg = $this->msg;
        if ($this->type === 'text') {
            $msg['text'] = self::previewTextMsg($msg);
        }
        return $msg;
    }

    /**
     * 提取消息内容
     * 根据消息类型（文件、文本等）提取相应的内容文本
     *
     * @param int $maxLength 最大长度，超过则截取，0表示不限制
     * @return string 提取出的消息文本内容
     */
    public function extractMessageContent(int $maxLength = 0): string
    {
        $reserves = [];
        switch ($this->type) {
            case "file":
                // 提取文件消息
                $result = " 文件：{$this->msg['name']}（大小：{$this->msg['size']}B，URL：{$this->msg['path']}） ";
                break;

            case "text":
                // 提取文本消息
                $result = $this->msg['text'] ?: '';
                if (empty($result)) {
                    return '';
                }

                // 提取快捷键
                if (preg_match("/<span[^>]*?data-quick-key=([\"'])([^\"']+?)\\1[^>]*?>(.*?)<\/span>/is", $result, $match)) {
                    $command = $match[2] ?? '';
                    $command = preg_replace("/^%3A\.?/", ":", $command);
                    $command = trim($command);
                    if ($command) {
                        return $command;
                    }
                }

                // 提及任务、文件、报告
                $result = preg_replace_callback_array([
                    // 用户
                    "/<span class=\"mention user\" data-id=\"(\d+)\">(.*?)<\/span>/" => function ($match) {
                        return "";
                    },

                    // 任务
                    "/<span class=\"mention task\" data-id=\"(\d+)\">#?(.*?)<\/span>/" => function ($match) {
                        return " 任务：{$match[2]} (任务ID：{$match[1]}) ";
                    },

                    // 文件
                    "/<a class=\"mention file\" href=\"([^\"']+?)\"[^>]*?>~?(.*?)<\/a>/" => function ($match) use (&$reserves) {
                        $idOrCode = "";
                        if (preg_match("/single\/file\/(.*?)$/", $match[1], $subMatch)) {
                            $idOrCode = " (" . (Base::isNumber($subMatch[1]) ? "文件ID：{$subMatch[1]}" : "文件分享码：{$subMatch[1]}") . ")";
                        }
                        return " 文件：{$match[2]}{$idOrCode} ";
                    },

                    // 报告
                    "/<a class=\"mention report\" href=\"([^\"']+?)\"[^>]*?>%?(.*?)<\/a>/" => function ($match) use (&$reserves) {
                        $idOrCode = "";
                        if (preg_match("/single\/report\/detail\/(.*?)$/", $match[1], $subMatch)) {
                            $idOrCode = " (" . (Base::isNumber($subMatch[1]) ? "报告ID：{$subMatch[1]}" : "报告分享码：{$subMatch[1]}") . ")";
                        }
                        return " 工作汇报：{$match[2]}{$idOrCode} ";
                    },
                ], $result);

                // 转成 markdown
                if (($this->msg['type'] ?? '') !== 'md') {
                    $result = Base::html2markdown($result);
                }
                break;

            default:
                // 其他类型消息不处理
                return '';
        }

        // 截取最大长度
        if ($maxLength > 0 && mb_strlen($result) > $maxLength) {
            $result = mb_substr($result, 0, $maxLength);
        }

        // 规范以斜杠开头的命令
        $result = preg_replace('/^\s*\\//', '/', $result);

        return $result;
    }

    /** 单条消息允许远程抓取图片的最大次数，防止塞入大量外链图片占满 Worker */
    public const MAX_REMOTE_IMAGE_FETCH_PER_MSG = 10;

    /**
     * 处理文本消息内容，用于发送前
     * @param $text
     * @param $dialog_id
     * @param callable|null $remoteFetcher 可选远程抓取回调（测试注入用）：fn(string $url): ?array
     * @return mixed|string|string[]
     */
    public static function formatMsg($text, $dialog_id, ?callable $remoteFetcher = null)
    {
        @ini_set("pcre.backtrack_limit", 999999999);
        $safeDialogId = intval($dialog_id);
        $remoteFetchCount = 0;
        $fetchRemoteImage = static function (string $url) use (&$remoteFetchCount, $remoteFetcher): ?array {
            if ($remoteFetchCount >= self::MAX_REMOTE_IMAGE_FETCH_PER_MSG) {
                return null;
            }
            $remoteFetchCount++;
            return $remoteFetcher !== null ? $remoteFetcher($url) : RemoteImageFetcher::fetch($url);
        };
        // 基础处理
        $text = preg_replace("/<(\/[a-zA-Z]+)\s*>/s", "<$1>", $text);
        // 图片 [:IMAGE:className:width:height:src:alt:]
        preg_match_all("/<img\s+src=\"data:image\/(png|jpg|jpeg|webp|gif);base64,(.*?)\"(.*?)>(<\/img>)*/s", $text, $matchs);
        foreach ($matchs[2] as $key => $base64) {
            $decoded = base64_decode($base64, true);
            $meta = is_string($decoded) ? RemoteImageFetcher::validateImageContent($decoded) : null;
            if ($meta === null) {
                $text = str_replace($matchs[0][$key], "[:IMAGE:browse:90:90:images/other/imgerr.jpg::]", $text);
                continue;
            }
            $imagePath = "uploads/chat/" . date("Ym") . "/" . $safeDialogId . "/";
            Base::makeDir(public_path($imagePath));
            $imagePath .= md5s($base64) . "." . $meta['extension'];
            if (Base::saveContentImage(public_path($imagePath), $decoded)) {
                $imageSize = RemoteImageFetcher::getLocalImageDimensions($imagePath) ?? [$meta['width'], $meta['height']];
                if ($extension = Image::thumbImage(public_path($imagePath), public_path($imagePath) . "_thumb.{*}", 320, 0, 80)) {
                    $imagePath .= "_thumb.{$extension}";
                }
                $text = str_replace($matchs[0][$key], "[:IMAGE:browse:{$imageSize[0]}:{$imageSize[1]}:{$imagePath}::]", $text);
            } else {
                $text = str_replace($matchs[0][$key], "[:IMAGE:browse:90:90:images/other/imgerr.jpg::]", $text);
            }
        }
        // 表情图片
        preg_match_all("/<img\s+class=\"emoticon\"(.*?)>/s", $text, $matchs);
        foreach ($matchs[1] as $key => $str) {
            preg_match("/data-asset=\"(.*?)\"/", $str, $matchAsset);
            preg_match("/data-name=\"(.*?)\"/", $str, $matchName);
            $asset = $matchAsset[1] ?? '';
            $imageSize = null;
            $imagePath = "";
            $imageName = "";
            if ($asset === "emosearch") {
                preg_match("/src=\"(.*?)\"/", $str, $matchSrc);
                if (!empty($matchSrc[1])) {
                    $srcUrl = html_entity_decode($matchSrc[1], ENT_QUOTES | ENT_HTML5, 'UTF-8');
                    $srcMd5 = md5($srcUrl);
                    $imageDir = "uploads/emosearch/" . substr($srcMd5, 0, 2) . "/" . substr($srcMd5, 32 - 2) . "/";
                    $basePath = $imageDir . md5s($srcUrl);
                    $cached = RemoteImageFetcher::findCachedLocalImage($basePath);
                    if ($cached !== null) {
                        $imagePath = $cached['path'];
                        $imageSize = [$cached['width'], $cached['height']];
                    } else {
                        $fetched = $fetchRemoteImage($srcUrl);
                        if ($fetched !== null) {
                            Base::makeDir(public_path($imageDir));
                            $targetPath = $basePath . "." . $fetched['extension'];
                            if (file_put_contents(public_path($targetPath), $fetched['content']) !== false) {
                                $imagePath = $targetPath;
                                $imageSize = RemoteImageFetcher::getLocalImageDimensions($targetPath) ?? [$fetched['width'], $fetched['height']];
                            }
                        }
                    }
                }
            } elseif ($asset !== '') {
                $safeAsset = RemoteImageFetcher::resolveSafeLocalImagePath($asset, true);
                if ($safeAsset !== null) {
                    $dims = RemoteImageFetcher::getLocalImageDimensions($safeAsset);
                    if ($dims !== null) {
                        $imagePath = $safeAsset;
                        $imageName = str_replace([':', '"', "'", '<', '>'], '', $matchName[1] ?? '');
                        $imageSize = $dims;
                    }
                }
            }
            if ($imageSize) {
                $text = str_replace($matchs[0][$key], "[:IMAGE:emoticon:{$imageSize[0]}:{$imageSize[1]}:{$imagePath}:{$imageName}:]", $text);
            } else {
                $text = str_replace($matchs[0][$key], "[:IMAGE:browse:90:90:images/other/imgerr.jpg::]", $text);
            }
        }
        // 其他网络图片
        $imageSaveLocal = Base::settingFind("system", "image_save_local");
        preg_match_all("/<img[^>]*?src=([\"'])(.*?(png|jpg|jpeg|webp|gif).*?)\\1[^>]*?>/is", $text, $matchs);
        foreach ($matchs[2] as $key => $str) {
            $rawSrc = html_entity_decode($str, ENT_QUOTES | ENT_HTML5, 'UTF-8');
            $localRelativePath = RemoteImageFetcher::resolveSafeLocalImagePath($rawSrc, str_starts_with($rawSrc, '{{RemoteURL}}'));
            if ($imageSaveLocal === 'close') {
                if ($localRelativePath !== null) {
                    $dims = RemoteImageFetcher::getLocalImageDimensions($localRelativePath);
                    $imageSize = $dims !== null ? $dims : ["auto", "auto"];
                    $finalSrc = "{{RemoteURL}}{$localRelativePath}";
                } elseif (RemoteImageFetcher::isSafeExternalOrRelativeSrc($rawSrc)) {
                    // 安全跳过远程尺寸探测，绝不对远程 URL 或本地任意路径调用 getimagesize
                    $imageSize = ["auto", "auto"];
                    $finalSrc = $rawSrc;
                } else {
                    $text = str_replace($matchs[0][$key], "[:IMAGE:browse:90:90:images/other/imgerr.jpg::]", $text);
                    continue;
                }
                $imagePath = "base64-" . base64_encode($finalSrc);
                $text = str_replace($matchs[0][$key], "[:IMAGE:browse:{$imageSize[0]}:{$imageSize[1]}:{$imagePath}::]", $text);
                continue;
            }
            if ($localRelativePath !== null) {
                $imageSize = RemoteImageFetcher::getLocalImageDimensions($localRelativePath);
                if ($imageSize === null) {
                    $text = str_replace($matchs[0][$key], "[:IMAGE:browse:90:90:images/other/imgerr.jpg::]", $text);
                    continue;
                }
                $imagePath = $localRelativePath;
                if ($extension = Image::thumbImage(public_path($imagePath), public_path($imagePath) . "_thumb.{*}", 320, 0, 80)) {
                    $imagePath .= "_thumb.{$extension}";
                }
                $text = str_replace($matchs[0][$key], "[:IMAGE:browse:{$imageSize[0]}:{$imageSize[1]}:{$imagePath}::]", $text);
                continue;
            }
            $imageDir = "uploads/chat/" . date("Ym") . "/" . $safeDialogId . "/";
            $basePath = $imageDir . md5s($rawSrc);
            $cached = RemoteImageFetcher::findCachedLocalImage($basePath, $matchs[3][$key] ?? null);
            if ($cached !== null) {
                $imagePath = $cached['path'];
                $imageSize = [$cached['width'], $cached['height']];
                if ($extension = Image::thumbImage(public_path($imagePath), public_path($imagePath) . "_thumb.{*}", 320, 0, 80)) {
                    $imagePath .= "_thumb.{$extension}";
                }
                $text = str_replace($matchs[0][$key], "[:IMAGE:browse:{$imageSize[0]}:{$imageSize[1]}:{$imagePath}::]", $text);
            } else {
                if ($remoteFetchCount >= self::MAX_REMOTE_IMAGE_FETCH_PER_MSG) {
                    if (RemoteImageFetcher::isSafeExternalOrRelativeSrc($rawSrc)) {
                        $imagePath = "base64-" . base64_encode($rawSrc);
                        $text = str_replace($matchs[0][$key], "[:IMAGE:browse:auto:auto:{$imagePath}::]", $text);
                    } else {
                        $text = str_replace($matchs[0][$key], "[:IMAGE:browse:90:90:images/other/imgerr.jpg::]", $text);
                    }
                    continue;
                }
                $fetched = $fetchRemoteImage($rawSrc);
                if ($fetched === null) {
                    $text = str_replace($matchs[0][$key], "[:IMAGE:browse:90:90:images/other/imgerr.jpg::]", $text);
                } else {
                    Base::makeDir(public_path($imageDir));
                    $imagePath = $basePath . "." . $fetched['extension'];
                    if (Base::saveContentImage(public_path($imagePath), $fetched['content'])) {
                        $imageSize = RemoteImageFetcher::getLocalImageDimensions($imagePath) ?? [$fetched['width'], $fetched['height']];
                        if ($extension = Image::thumbImage(public_path($imagePath), public_path($imagePath) . "_thumb.{*}", 320, 0, 80)) {
                            $imagePath .= "_thumb.{$extension}";
                        }
                        $text = str_replace($matchs[0][$key], "[:IMAGE:browse:{$imageSize[0]}:{$imageSize[1]}:{$imagePath}::]", $text);
                    } else {
                        $text = str_replace($matchs[0][$key], "[:IMAGE:browse:90:90:images/other/imgerr.jpg::]", $text);
                    }
                }
            }
        }
        // @成员、#任务、~文件、%报告
        preg_match_all("/<span\s+class=\"mention\"(.*?)>.*?<\/span>.*?<\/span>.*?<\/span>/s", $text, $matchs);
        foreach ($matchs[1] as $key => $str) {
            preg_match("/data-denotation-char=\"(.*?)\"/", $str, $matchChar);
            preg_match("/data-id=\"(.*?)\"/", $str, $matchId);
            preg_match("/data-value=\"(.*?)\"/s", $str, $matchValye);
            $keyId = $matchId[1];
            if ($matchChar[1] === "~") {
                // 文件特殊处理
                if (Base::isNumber($keyId)) {
                    $file = File::permissionFind($keyId, User::auth());
                    if ($file->type == 'folder') {
                        throw new ApiException('文件夹不支持分享');
                    }
                    $fileLink = $file->getShareLink(User::userid());
                    $keyId = $fileLink['code'];
                } else {
                    preg_match("/\/single\/file\/(.*?)$/i", $keyId, $match);
                    if ($match && strlen($match[1]) >= 8) {
                        $keyId = $match[1];
                    } else {
                        throw new ApiException('文件分享错误');
                    }
                }
            } elseif ($matchChar[1] === "%") {
                // 报告特殊处理
                if (Base::isNumber($keyId)) {
                    $reportLink = ReportLink::generateLink($keyId, User::userid());
                    $keyId = $reportLink['code'];
                } else {
                    preg_match("/\/single\/report\/detail\/(.*?)$/i", $keyId, $match);
                    if ($match && strlen($match[1]) >= 8) {
                        $keyId = $match[1];
                    } else {
                        throw new ApiException('报告分享错误');
                    }
                }
            }
            $text = str_replace($matchs[0][$key], "[:{$matchChar[1]}:{$keyId}:{$matchValye[1]}:]", $text);
        }
        // 处理快捷消息
        preg_match_all("/<span[^>]*?data-quick-key=([\"'])([^\"']+?)\\1[^>]*?>(.*?)<\/span>/is", $text, $matchs);
        foreach ($matchs[0] as $key => $str) {
            $quickKey = $matchs[2][$key];
            $quickLabel = $matchs[3][$key];
            if ($quickKey && $quickLabel) {
                $quickKey = str_replace(":", "", $quickKey);
                $quickLabel = str_replace(":", "", $quickLabel);
                $text = str_replace($str, "[:QUICK:{$quickKey}:{$quickLabel}:]", $text);
            }
        }
        // 处理 li 标签
        preg_match_all("/<li[^>]*?>/i", $text, $matchs);
        foreach ($matchs[0] as $str) {
            if (preg_match("/data-list=['\"](bullet|ordered|checked|unchecked)['\"]/i", $str, $match)) {
                $text = str_replace($str, '<li data-list="' . $match[1] . '">', $text);
            } else {
                $text = str_replace($str, '<li>', $text);
            }
        }
        // 处理链接标签
        preg_match_all("/<a[^>]*?href=([\"'])([^\"']+?)\\1[^>]*?>(.*?)<\/a>/is", $text, $matchs);
        foreach ($matchs[0] as $key => $str) {
            $herf = $matchs[2][$key];
            $title = $matchs[3][$key] ?: $herf;
            if (self::formatLink($str, strip_tags($title), $text)) {
                continue;
            }
            $herf = base64_encode($herf);
            $title = base64_encode($title);
            $text = str_replace($str, "[:LINK:{$herf}:{$title}:]", $text);
        }
        // 分享链接
        preg_match_all("/(https?:\/\/)((\w|=|\?|\.|\/|&|-|:|\+|%|;|#|@|,|!)+)/i", $text, $matchs);
        if ($matchs) {
            foreach ($matchs[0] as $str) {
                self::formatLink($str, $str, $text);
            }
        }
        // 过滤标签
        $text = strip_tags($text, '<blockquote> <strong> <pre> <ol> <ul> <li> <em> <p> <s> <u> <a>');
        $text = preg_replace_callback("/\<(blockquote|strong|pre|ol|ul|em|p|s|u)(.*?)\>/is", function (array $match) {    // 不用去除 li 和 a 标签，上面已经处理过了
            preg_match("/<[^>]*?style=([\"'])(.*?)\\1[^>]*?>/is", $match[0], $matchs);
            $attach = '';
            if ($matchs) {
                $styleArray = explode(';', $matchs[2]);
                $validStyles = array_filter($styleArray, function ($styleItem) {
                    return preg_match('/\s*(?:color|font-size|background-color|font-weight|font-family|text-decoration|font-style)\s*:/i', $styleItem); // 只保留指定样式
                });
                if ($validStyles) {
                    $attach = ' style="' . implode(';', $validStyles) . '"';
                }
            }
            return "<{$match[1]}{$attach}>";
        }, $text);
        $text = preg_replace_callback("/\[:LINK:(.*?):(.*?):\]/i", function (array $match) {
            return "<a href=\"" . base64_decode($match[1]) . "\" target=\"_blank\">" . base64_decode($match[2]) . "</a>";
        }, $text);
        $text = preg_replace_callback("/\[:IMAGE:(.*?):(.*?):(.*?):(.*?):(.*?):\]/i", function (array $match) {
            $wh = $match[2] === 'auto' ? "" : " width=\"{$match[2]}\" height=\"{$match[3]}\"";
            $src = str_starts_with($match[4], "base64-") ? base64_decode(substr($match[4], 7)) : "{{RemoteURL}}{$match[4]}";
            return "<img class=\"{$match[1]}\"{$wh} src=\"{$src}\" alt=\"{$match[5]}\"/>";
        }, $text);
        $text = preg_replace("/\[:@:(.*?):(.*?):\]/i", "<span class=\"mention user\" data-id=\"$1\">@$2</span>", $text);
        $text = preg_replace("/\[:#:(.*?):(.*?):\]/is", "<span class=\"mention task\" data-id=\"$1\">#$2</span>", $text);
        $text = preg_replace("/\[:~:(.*?):(.*?):\]/i", "<a class=\"mention file\" href=\"{{RemoteURL}}single/file/$1\" target=\"_blank\">~$2</a>", $text);
        $text = preg_replace("/\[:%:(.*?):(.*?):\]/i", "<a class=\"mention report\" href=\"{{RemoteURL}}single/report/detail/$1\" target=\"_blank\">%$2</a>", $text);
        $text = preg_replace("/\[:QUICK:(.*?):(.*?):\]/i", "<span data-quick-key=\"$1\">$2</span>", $text);
        return preg_replace("/^(<p><\/p>)+|(<p><\/p>)+$/i", "", $text);
    }

    /**
     * 链接转换处理
     * @param $search
     * @param $subject
     * @param $content
     * @return bool
     */
    public static function formatLink($search, $subject, &$content)
    {
        $ret = false;
        preg_match("/\/single\/file\/(.*?)$/i", $subject, $match);
        if ($match && strlen($match[1]) >= 8) {
            $file = File::select(['files.id', 'files.name', 'files.ext'])->join('file_links as L', 'files.id', '=', 'L.file_id')->where('L.code', $match[1])->first();
            if ($file && $file->name) {
                $name = $file->ext ? "{$file->name}.{$file->ext}" : $file->name;
                $content = str_replace($search, "[:~:{$match[1]}:{$name}:]", $content);
                $ret = true;
            }
        }
        preg_match("/\/single\/report\/detail\/(.*?)$/i", $subject, $match);
        if ($match && strlen($match[1]) >= 8) {
            $report = Report::select(['reports.id', 'reports.title'])->join('report_links as L', 'reports.id', '=', 'L.rid')->where('L.code', $match[1])->first();
            if ($report && $report->title) {
                $content = str_replace($search, "[:%:{$match[1]}:{$report->title}:]", $content);
                $ret = true;
            }
        }
        return $ret;
    }

    /**
     * 发送消息、修改消息
     * @param string $action            动作
     * - null：发送消息
     * - reply-98：回复消息ID=98
     * - update-99：更新消息ID=99（标记修改）
     * - change-99：更新消息ID=99（不标记修改）
     * - forward-99：转发消息ID=99
     * @param int $dialog_id            会话ID（即 聊天室ID）
     * @param string $type              消息类型
     * @param array $msg                发送的消息
     * @param int|null $sender          发送的会员ID（默认自己，0为系统）
     * @param bool $push_self           推送-是否推给自己
     * @param bool $push_retry          推送-失败后重试1次（有时候在事务里执行，数据还没生成时会出现找不到消息的情况）
     * @param bool|null $push_silence   推送-静默
     * - type = [text|file|record|meeting]  默认为：false
     * @param string|null $search_key   搜索关键词（用于搜索，留空则自动生成）
     * @param int|null $session_id      写入的会话分段（默认会话当前分段；AI 私聊的回复要落在发问时的分段）
     * @return array
     */
    public static function sendMsg($action, $dialog_id, $type, $msg, $sender = null, $push_self = false, $push_retry = false, $push_silence = null, $search_key = null, $session_id = null)
    {
        $link = 0;
        $mtype = $type;
        if ($type === 'text') {
            if (str_contains($msg['text'], '<a ') || preg_match("/https?:\/\//", $msg['text'])) {
                $link = 1;
            }
            if (str_contains($msg['text'], '<img ')) {
                $mtype = str_contains($msg['text'], '"emoticon"') ? 'emoticon' : 'image';
            }
            preg_match_all("/@([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,6})/i", $msg['text'], $matchs);
            foreach($matchs[0] as $key => $item) {
                $aiUser = User::whereEmail($matchs[1][$key])->whereDisableAt(null)->first();
                if ($aiUser) {
                    $msg['text'] = str_replace($item, "<span class=\"mention user\" data-id=\"{$aiUser->userid}\">@{$aiUser->nickname}</span>", $msg['text']);
                }
            }
        } elseif ($type === 'file') {
            if (in_array($msg['ext'], ['jpg', 'jpeg', 'webp', 'png', 'gif'])) {
                $mtype = 'image';
            }
        } elseif ($type === 'location') {
            if (preg_match('/^https?:\/\//i', (string) ($msg['thumb'] ?? ''))) {
                $fetched = RemoteImageFetcher::fetch((string) $msg['thumb']);
                if ($fetched === null) {
                    throw new ApiException('获取地图快照失败');
                }
                if ($fetched['width'] < 20 || $fetched['height'] < 20) {
                    throw new ApiException('地图快照尺寸太小');
                }
                $fileUrl = "uploads/chat/" . date("Ym") . "/" . intval($dialog_id) . "/" . md5s($msg['thumb']) . "." . $fetched['extension'];
                $filePath = public_path($fileUrl);
                Base::makeDir(dirname($filePath));
                if (!Base::saveContentImage($filePath, $fetched['content'])) {
                    throw new ApiException('保存地图快照失败');
                }
                $imageSize = RemoteImageFetcher::getLocalImageDimensions($fileUrl) ?? [$fetched['width'], $fetched['height']];
                $msg['thumb_original'] = $msg['thumb'];
                $msg['thumb'] = $fileUrl;
                $msg['width'] = $imageSize[0];
                $msg['height'] = $imageSize[1];
            }
        }
        if ($type === 'merge-forward') {
            $mtype = 'merge-forward';
        }
        if ($push_silence === null) {
            $push_silence = !in_array($type, ["text", "file", "record", "meeting"]);
        }
        //
        $update_id = intval(preg_match("/^update-(\d+)$/", $action, $match) ? $match[1] : 0);
        $change_id = intval(preg_match("/^change-(\d+)$/", $action, $match) ? $match[1] : 0);
        $reply_id = intval(preg_match("/^reply-(\d+)$/", $action, $match) ? $match[1] : 0);
        $forward_id = intval(preg_match("/^forward-(\d+)$/", $action, $match) ? $match[1] : 0);
        $sender = $sender === null ? User::userid() : $sender;
        //
        $dialog = WebSocketDialog::find($dialog_id);
        if (empty($dialog)) {
            throw new ApiException('获取会话失败');
        }
        if ($sender > 0) {
            $dialog->checkMute($sender);
        }
        //
        $modify = 1;
        if ($change_id) {
            $modify = 0;
            $update_id = $change_id;
        }
        if ($update_id) {
            // 修改
            $dialogMsg = self::whereId($update_id)->whereDialogId($dialog_id)->first();
            if (empty($dialogMsg)) {
                throw new ApiException('消息不存在');
            }
            $oldMsg = Base::json2array($dialogMsg->getRawOriginal('msg'));
            if ($dialogMsg->type === 'vote') {
                if ($dialogMsg->userid != $sender) {
                    $msg = [
                        'votes' => $msg['votes'],
                    ];
                }
            } else {
                if (!in_array($dialogMsg->type, ['text', 'template'])) {
                    throw new ApiException('此消息不支持此操作');
                }
                if ($dialogMsg->userid != $sender) {
                    throw new ApiException('仅支持修改自己的消息');
                }
            }
            //
            $updateData = [
                'type' => $type,
                'mtype' => $mtype,
                'link' => $link,
                'msg' => array_merge($oldMsg, $msg),
                'modify' => $modify,
            ];
            $dialogMsg->updateInstance($updateData);
            $dialogMsg->generateKeyAndSave($search_key);
            MessageAttachmentService::syncSafely($dialogMsg, true);
            ProjectTaskRelation::recordMentionsFromMessage($dialogMsg);
            //
            WebSocketDialogUser::whereDialogId($dialog->id)->whereUserid($sender)->whereHide(1)->change([
                'hide' => 0,    // 修改消息时，显示会话（仅自己）
                'updated_at' => Carbon::now()->toDateTimeString('millisecond'),
            ]);
            //
            $dialogMsg->msgJoinGroup($dialog);
            //
            $dialog->pushMsg('update', array_merge($updateData, [
                'id' => $dialogMsg->id
            ]));
            //
            return Base::retSuccess('修改成功', $dialogMsg);
        } else {
            // 发送
            if ($reply_id) {
                // 回复
                $replyRow = self::whereId($reply_id)->whereDialogId($dialog_id)->first();
                if (empty($replyRow)) {
                    throw new ApiException('回复的消息不存在');
                }
                $replyMsg = Base::json2array($replyRow->getRawOriginal('msg'));
                unset($replyMsg['reply_data']);
                $msg['reply_data'] = [
                    'id' => $replyRow->id,
                    'userid' => $replyRow->userid,
                    'type' => $replyRow->type,
                    'msg' => $replyMsg,
                ];
                $replyRow->increment('reply_num');
            }
            //
            $dialogMsg = self::createInstance([
                'dialog_id' => $dialog_id,
                'dialog_type' => $dialog->type,
                'session_id' => $session_id ?: $dialog->session_id,
                'reply_id' => $reply_id,
                'forward_id' => $forward_id,
                'userid' => $sender,
                'type' => $type,
                'mtype' => $mtype,
                'link' => $link,
                'bot' => User::isBot($sender) ? 1 : 0,
                'msg' => $msg,
                'read' => 0,
            ]);
            AbstractModel::transaction(function () use ($search_key, $dialogMsg) {
                $dialogMsg->send = 1;
                $dialogMsg->generateKeyAndSave($search_key);
                //
                WebSocketDialogSession::touchActivity($dialogMsg->session_id);
                WebSocketDialogSession::updateTitle($dialogMsg->session_id, $dialogMsg);
                //
                if ($dialogMsg->type === 'meeting') {
                    MeetingMsg::createInstance([
                        'meetingid' => $dialogMsg->msg['meetingid'],
                        'dialog_id' => $dialogMsg->dialog_id,
                        'msg_id' => $dialogMsg->id,
                    ])->save();
                }
                //
                WebSocketDialogUser::whereDialogId($dialogMsg->dialog_id)->change([
                    'hide' => 0,    // 有新消息时，显示会话（会话内所有会员）
                    'last_at' => Carbon::now(),
                    'updated_at' => Carbon::now()->toDateTimeString('millisecond'),
                ]);
            });
            MessageAttachmentService::syncSafely($dialogMsg);
            ProjectTaskRelation::recordMentionsFromMessage($dialogMsg);
            //
            $task = new WebSocketDialogMsgTask($dialogMsg->id);
            if ($push_self) {
                $task->setIgnoreFd(null);
            }
            if ($push_retry) {
                $task->setMsgNotExistRetry(true);
            }
            if ($push_silence) {
                $task->setSilence($push_silence);
            }
            Task::deliver($task);
            //
            return Base::retSuccess('发送成功', $dialogMsg);
        }
    }

    /**
     * 批量发送消息
     * @param User $user        发送的会员
     * @param array $userids    接收的会员ID
     * @param array $dialogids  接收的会话ID
     * @param string $msgText   发送的消息
     * @return array
     */
    public static function sendMsgBatch($user, $userids, $dialogids, $msgText)
    {
        return AbstractModel::transaction(function() use ($user, $userids, $dialogids, $msgText) {
            $targetDialogs = [];
            if ($dialogids) {
                if (!is_array($dialogids)) {
                    $dialogids = [$dialogids];
                }
                foreach ($dialogids as $dialogid) {
                    $dialogid = intval($dialogid);
                    if (isset($targetDialogs[$dialogid])) {
                        continue;
                    }
                    $dialog = WebSocketDialog::checkDialog($dialogid);
                    $targetDialogs[$dialog->id] = $dialog;
                }
            }
            if ($userids) {
                if (!is_array($userids)) {
                    $userids = [$userids];
                }
                foreach ($userids as $userid) {
                    if (!User::whereUserid($userid)->exists()) {
                        continue;
                    }
                    $dialog = WebSocketDialog::checkUserDialog($user, $userid);
                    if ($dialog && !isset($targetDialogs[$dialog->id])) {
                        $targetDialogs[$dialog->id] = $dialog;
                    }
                }
            }
            $msgs = [];
            foreach ($targetDialogs as $dialog) {
                $res = WebSocketDialogMsg::sendMsg(null, $dialog->id, 'text', ['text' => $msgText], $user->userid);
                if (Base::isSuccess($res)) {
                    $msgs[] = $res['data'];
                }
            }
            return Base::retSuccess('发送成功', [
                'msgs' => $msgs
            ]);
        });
    }

    /**
     * 将被@的人加入群
     * @param WebSocketDialog $dialog 对话
     * @return array
     */
    public function msgJoinGroup(WebSocketDialog $dialog)
    {
        $updateds = [];
        $silences = [];
        foreach ($dialog->dialogUser as $dialogUser) {
            $updateds[$dialogUser->userid] = $dialogUser->updated_at;
            $silences[$dialogUser->userid] = $dialogUser->silence;
        }
        $userids = array_keys($silences);

        // 提及会员
        $mentions = [];
        if ($this->type === 'text') {
            preg_match_all("/<span class=\"mention user\" data-id=\"(\d+)\">/", $this->msg['text'], $matchs);
            if ($matchs) {
                $mentions = array_values(array_filter(array_unique($matchs[1])));
            }
        } elseif ($this->type === 'template' && is_array($this->msg['mentions'] ?? null)) {
            // 模板消息要 @ 的人单独存在 mentions 里（正文是待翻译的原文）
            $mentions = array_values(array_filter(array_unique(array_map(fn($item) => strval(intval($item['userid'] ?? 0)), $this->msg['mentions']))));
        }

        // 将会话以外的成员加入会话内
        $diffids = array_values(array_diff($mentions, $userids));
        if ($diffids) {
            // 仅(群聊)且(是群主或没有群主)才可以@成员以外的人
            if ($dialog->type === 'group' && in_array($dialog->owner_id, [0, $this->userid])) {
                $dialog->joinGroup($diffids, $this->userid);
                $dialog->pushMsg("groupJoin", null, $diffids);
                $userids = array_values(array_unique(array_merge($mentions, $userids)));
            }
        }

        return compact('updateds', 'silences', 'userids', 'mentions');
    }
}
