<?php

namespace App\Module\AiEmployee;

use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\WebSocketDialogMsgRead;
use App\Models\WebSocketDialogUser;
use App\Module\AppPush\AppPush;
use App\Module\AppPush\PushContentFormatter;
use App\Module\Doo;
use App\Tasks\PushAppMsg;
use App\Tasks\PushTask;
use Hhxsv5\LaravelS\Swoole\Task\Task;

/**
 * 员工私聊里回复有了结果（结束、出错、等待确认）：提醒发起人
 *
 * 占位消息发出时成员可能正看着，“...”早已算作已读；有结果时重新记为未读，
 * 正在看的客户端会立刻再报已读，手机推送延迟几秒，期间已读就不推。
 */
class EmployeeNotice
{
    private const APP_PUSH_DELAY = 5;

    public static function replied(WebSocketDialogMsg $msg, int $initiator): void
    {
        if ($msg->dialog_type !== 'user' || $initiator <= 0) {
            return;
        }
        $read = WebSocketDialogMsgRead::whereMsgId($msg->id)->whereUserid($initiator)->first();
        $dialogUser = WebSocketDialogUser::whereDialogId($msg->dialog_id)->whereUserid($initiator)->first();
        if (!$read || !$dialogUser) {
            return;
        }
        if ($read->read_at) {
            $read->read_at = null;
            $read->save();
            WebSocketDialogMsg::whereId($msg->id)->where('read', '>', 0)->decrement('read');
        }
        PushTask::push([
            [
                'userid' => $initiator,
                'msg' => [
                    'type' => 'dialog',
                    'mode' => 'update',
                    'data' => ['id' => $msg->id, 'read_at' => null],
                ],
            ],
            [
                'userid' => $initiator,
                'msg' => [
                    'type' => 'dialog',
                    'mode' => 'groupUpdate',
                    'data' => ['id' => $msg->dialog_id] + WebSocketDialog::generateUnread($msg->dialog_id, $initiator),
                ],
            ],
        ], false);
        if (!$dialogUser->silence && AppPush::enabled()) {
            self::appPush($msg, $initiator);
        }
    }

    private static function appPush(WebSocketDialogMsg $msg, int $initiator): void
    {
        $user = User::whereUserid($initiator)->whereDisableAt(null)->first();
        if (!$user) {
            return;
        }
        Doo::setLanguage($user->lang);
        $formatted = PushContentFormatter::format(
            (string)User::userid2nickname($msg->userid),
            (string)WebSocketDialogMsg::previewMsg($msg),
            false
        );
        if (!$formatted) {
            return;
        }
        $task = new PushAppMsg([$initiator], [
            'title' => $formatted['title'],
            'body' => $formatted['body'],
            'description' => "MID:{$msg->id}",
            'seconds' => 3600,
            'badge' => 1,
            'extra' => [
                'dialog_id' => $msg->dialog_id,
                'msg_id' => $msg->id,
            ],
        ]);
        $task->delay(self::APP_PUSH_DELAY);
        Task::deliver($task);
    }
}
