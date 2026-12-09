<?php

namespace App\Models;

use App\Module\Base;
use App\Tasks\UpdateSessionTitleViaAiTask;
use Hhxsv5\LaravelS\Swoole\Task\Task;
use Cache;
use DB;

/**
 * App\Models\WebSocketDialogSession
 *
 * @property int $id
 * @property int $dialog_id 对话ID
 * @property string $title 会话标题
 * @property \Illuminate\Support\Carbon|null $last_at 最后一条消息时间
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property-read \App\Models\WebSocketDialog|null $dialog
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelAppend()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelHidden()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel change($array)
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel getKeyValue()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession newModelQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession newQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession query()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel remove()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel saveOrIgnore()
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession whereCreatedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession whereDialogId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession whereId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession whereLastAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession whereTitle($value)
 * @method static \Illuminate\Database\Eloquent\Builder|WebSocketDialogSession whereUpdatedAt($value)
 * @mixin \Eloquent
 */
class WebSocketDialogSession extends AbstractModel
{
    /**
     * 可以批量赋值的属性
     *
     * @var array
     */
    protected $fillable = [
        'dialog_id',
        'title',
        'last_at',
    ];

    protected $casts = [
        'last_at' => 'datetime',
    ];

    /**
     * 获取关联的对话
     */
    public function dialog()
    {
        return $this->belongsTo(WebSocketDialog::class, 'dialog_id');
    }

    /**
     * 分段有新消息：记最近活动时间（分段列表排序、浮窗“2 小时内续上”都靠它）
     */
    public static function touchActivity($sessionId): void
    {
        if ($sessionId) {
            self::whereId($sessionId)->update(['last_at' => now()]);
        }
    }

    /**
     * 定位消息时若目标消息落在另一仍存在的历史分段，自动切换会话的当前分段
     */
    public static function switchToMessage(WebSocketDialog $dialog, int $msgId): bool
    {
        $currentSessionId = intval($dialog->session_id);
        if ($currentSessionId <= 0 || $msgId <= 0) {
            return false;
        }
        $targetSessionId = intval(
            WebSocketDialogMsg::whereDialogId($dialog->id)
                ->whereId($msgId)
                ->value('session_id')
        );
        if ($targetSessionId <= 0 || $targetSessionId === $currentSessionId) {
            return false;
        }
        if (!self::whereId($targetSessionId)->whereDialogId($dialog->id)->exists()) {
            return false;
        }
        $dialog->session_id = $targetSessionId;
        $dialog->save();
        return true;
    }

    /**
     * 各分段里给这个成员的未读数
     *
     * @param int $dialogId
     * @param int $userid
     * @param int[] $sessionIds
     * @return array<int, int> 分段ID → 未读数（没有未读的不在里面）
     */
    public static function unreadCounts(int $dialogId, int $userid, array $sessionIds): array
    {
        if (!$sessionIds) {
            return [];
        }
        $msgs = (new WebSocketDialogMsg())->getTable();
        $reads = (new WebSocketDialogMsgRead())->getTable();
        return WebSocketDialogMsgRead::query()
            ->join($msgs, "{$msgs}.id", '=', "{$reads}.msg_id")
            ->where("{$reads}.dialog_id", $dialogId)
            ->where("{$reads}.userid", $userid)
            ->whereNull("{$reads}.read_at")
            ->whereNull("{$msgs}.deleted_at")
            ->whereIn("{$msgs}.session_id", $sessionIds)
            ->groupBy("{$msgs}.session_id")
            ->selectRaw('`' . DB::getTablePrefix() . "{$msgs}`.`session_id` as sid, count(*) as num")
            ->pluck('num', 'sid')
            ->map(fn($num) => intval($num))
            ->all();
    }

    /**
     * @param $sessionId
     * @param WebSocketDialogMsg $dialogMsg
     * @return void
     */
    public static function updateTitle($sessionId, $dialogMsg)
    {
        if (!$sessionId) {
            return;
        }
        if ($dialogMsg->type != 'text') {
            return;
        }
        if ($dialogMsg->msg['text'] === '...') {
            return;
        }
        $cacheKey = 'dialog_session_title_' . $sessionId;
        if (Cache::has($cacheKey)) {
            return;
        }
        $title = $dialogMsg->key ?: WebSocketDialogMsg::previewTextMsg($dialogMsg->msg) ?: 'Untitled';
        $session = self::whereId($sessionId)->first();
        if (!$session) {
            return;
        }
        Cache::forever($cacheKey, true);
        if ($session->title !== '') {
            return; // 已有标题（迁来的旧会话、改过名的）
        }
        $session->title = $title;
        $session->save();
        Task::deliver(new UpdateSessionTitleViaAiTask($session->id, $dialogMsg->msg['text']));
    }
}
