<?php

namespace Tests\Unit;

use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\WebSocketDialogSession;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class WebSocketDialogSessionTest extends TestCase
{
    use DatabaseTransactions;

    public function test_switch_to_message_switches_session_when_target_is_in_another_live_session(): void
    {
        $now = Carbon::now();
        $dialogId = WebSocketDialog::insertGetId([
            'type' => 'user',
            'group_type' => '',
            'session_id' => 0,
            'name' => 'AI 助手',
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $sessionA = WebSocketDialogSession::insertGetId([
            'dialog_id' => $dialogId,
            'title' => '晨间简报',
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $sessionB = WebSocketDialogSession::insertGetId([
            'dialog_id' => $dialogId,
            'title' => '当前会话',
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        WebSocketDialog::whereId($dialogId)->update(['session_id' => $sessionB]);
        $dialog = WebSocketDialog::findOrFail($dialogId);

        $msgInA = WebSocketDialogMsg::insertGetId([
            'dialog_id' => $dialogId,
            'session_id' => $sessionA,
            'userid' => 1,
            'type' => 'text',
            'msg' => '{"text":"简报"}',
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $msgInB = WebSocketDialogMsg::insertGetId([
            'dialog_id' => $dialogId,
            'session_id' => $sessionB,
            'userid' => 1,
            'type' => 'text',
            'msg' => '{"text":"当前"}',
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $deletedMsgInA = WebSocketDialogMsg::insertGetId([
            'dialog_id' => $dialogId,
            'session_id' => $sessionA,
            'userid' => 1,
            'type' => 'text',
            'msg' => '{"text":"已删"}',
            'deleted_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $orphanMsg = WebSocketDialogMsg::insertGetId([
            'dialog_id' => $dialogId,
            'session_id' => $sessionB + 999999,
            'userid' => 1,
            'type' => 'text',
            'msg' => '{"text":"分段已删"}',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        // 同分段、已删除消息、所在分段已删除、不存在的消息：不切换
        $this->assertFalse(WebSocketDialogSession::switchToMessage($dialog, $msgInB));
        $this->assertFalse(WebSocketDialogSession::switchToMessage($dialog, $deletedMsgInA));
        $this->assertFalse(WebSocketDialogSession::switchToMessage($dialog, $orphanMsg));
        $this->assertFalse(WebSocketDialogSession::switchToMessage($dialog, $orphanMsg + 100));
        $this->assertSame($sessionB, intval($dialog->fresh()->session_id));

        // 另一仍存在的分段：自动切换并持久化
        $this->assertTrue(WebSocketDialogSession::switchToMessage($dialog, $msgInA));
        $this->assertSame($sessionA, intval($dialog->session_id));
        $this->assertSame($sessionA, intval($dialog->fresh()->session_id));
    }

    public function test_switch_to_message_ignores_non_segmented_dialog(): void
    {
        $now = Carbon::now();
        $dialogId = WebSocketDialog::insertGetId([
            'type' => 'group',
            'group_type' => '',
            'session_id' => 0,
            'name' => '普通群',
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $dialog = WebSocketDialog::findOrFail($dialogId);
        $msgId = WebSocketDialogMsg::insertGetId([
            'dialog_id' => $dialogId,
            'session_id' => 0,
            'userid' => 1,
            'type' => 'text',
            'msg' => '{"text":"普通"}',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $this->assertFalse(WebSocketDialogSession::switchToMessage($dialog, $msgId));
    }
}
