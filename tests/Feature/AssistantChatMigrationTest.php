<?php

namespace Tests\Feature;

use App\Models\AiConversation;
use App\Models\AiMessage;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\WebSocketDialogMsgRead;
use App\Models\WebSocketDialogSession;
use App\Models\WebSocketDialogUser;
use App\Module\AiEmployee\EmployeeService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

/**
 * AI 助手浮窗并进私聊的升级迁移：数量对得上、可重复执行、不产生未读、不动会话列表
 */
class AssistantChatMigrationTest extends TestCase
{
    use DatabaseTransactions;

    private function migration(): object
    {
        require_once database_path('migrations/2026_11_23_000001_move_assistant_chats_into_dialog.php');
        return new \MoveAssistantChatsIntoDialog();
    }

    private function makeUser(string $email): User
    {
        $user = User::createInstance([
            'email' => $email,
            'userimg' => '',
            'nickname' => 'TestUser',
            'profession' => '',
            'password' => md5('123456'),
            'bot' => 0,
        ]);
        $user->save();
        return $user;
    }

    private function conversation(User $user, string $title, array $messages, string $time): AiConversation
    {
        $conversation = AiConversation::createInstance([
            'userid' => $user->userid,
            'kind' => 'chat',
            'scope' => '',
            'scope_ref' => '',
            'title' => $title,
            'last_message_at' => $time,
            'message_count' => count($messages),
        ]);
        $conversation->created_at = $time;
        $conversation->save();
        foreach ($messages as [$role, $text, $status]) {
            $message = AiMessage::createInstance([
                'conversation_id' => $conversation->id,
                'userid' => $user->userid,
                'role' => $role,
                'parts' => json_encode([['type' => 'text', 'text' => $text]]),
                'status' => $status,
                'run_id' => $role === 'user' || $status === AiMessage::STATUS_PENDING ? '' : 'run-' . uniqid(),
                'model' => $role === 'user' ? '' : 'test-model',
            ]);
            $message->created_at = $time;
            $message->save();
        }
        return $conversation;
    }

    public function test_moves_chats_into_assistant_dialog_without_side_effects(): void
    {
        $assistant = EmployeeService::ensureAssistant();
        $this->assertNotNull($assistant, 'AI 助手需要已安装 AI 插件');
        $user = $this->makeUser('assistant-migrate@test.local');
        $dialog = WebSocketDialog::checkUserDialog($user, $assistant->userid);
        $member = WebSocketDialogUser::whereDialogId($dialog->id)->whereUserid($user->userid)->first();
        $member->hide = 1;
        $member->save();
        $memberBefore = $member->fresh()->only(['hide', 'last_at', 'updated_at']);
        $dialogBefore = WebSocketDialog::find($dialog->id)->updated_at;
        $existing = WebSocketDialogSession::whereDialogId($dialog->id)->pluck('id');

        $done = AiMessage::STATUS_DONE;
        $this->conversation($user, '第一段', [['user', '你好', $done], ['assistant', '你好，有什么可以帮你', $done]], '2026-11-01 10:00:00');
        $this->conversation($user, '', [['user', '看看我的任务', $done], ['assistant', '', AiMessage::STATUS_PENDING]], '2026-11-02 10:00:00');

        $this->migration()->up();

        $sessions = WebSocketDialogSession::whereDialogId($dialog->id)->whereNotIn('id', $existing)->orderBy('id')->get();
        $this->assertCount(2, $sessions);
        $this->assertSame('第一段', $sessions[0]->title);
        $this->assertSame('看看我的任务', $sessions[1]->title, '没标题的用第一句话，不让 AI 起标题');
        $this->assertSame('2026-11-01 10:00:00', $sessions[0]->created_at->format('Y-m-d H:i:s'));

        $msgs = WebSocketDialogMsg::whereDialogId($dialog->id)->orderBy('id')->get();
        $this->assertCount(4, $msgs);
        $this->assertSame([$sessions[0]->id, $sessions[0]->id, $sessions[1]->id, $sessions[1]->id], $msgs->pluck('session_id')->map('intval')->all());
        $this->assertSame('2026-11-01 10:00:00', $msgs[0]->created_at->format('Y-m-d H:i:s'));
        $this->assertSame('float', $msgs[0]->msg['origin']);
        $this->assertSame($msgs[0]->id, $msgs[1]->msg['ai']['ask']);
        $this->assertSame('error', $msgs[3]->msg['ai']['status'], '没起运行就中断的回复记为出错');

        $this->assertSame(0, WebSocketDialogMsgRead::whereDialogId($dialog->id)->whereNull('read_at')->count(), '搬来的消息全部已读');
        $this->assertEquals($memberBefore, $member->fresh()->only(['hide', 'last_at', 'updated_at']), '隐藏的私聊不会被顶出来，会话列表的排序不变');
        $this->assertEquals($dialogBefore, WebSocketDialog::find($dialog->id)->updated_at);

        $this->assertSame(0, AiConversation::whereUserid($user->userid)->whereKind('chat')->count());
        $this->assertSame(0, AiMessage::whereUserid($user->userid)->count());

        $this->migration()->up();
        $this->assertSame(2, WebSocketDialogSession::whereDialogId($dialog->id)->whereNotIn('id', $existing)->count(), '重复执行不再搬');
        $this->assertSame(4, WebSocketDialogMsg::whereDialogId($dialog->id)->count());
    }

    public function test_keeps_compose_conversations(): void
    {
        $assistant = EmployeeService::ensureAssistant();
        $this->assertNotNull($assistant);
        $user = $this->makeUser('assistant-migrate-compose@test.local');
        $compose = $this->conversation($user, '生成', [['user', '写个汇报', AiMessage::STATUS_DONE]], '2026-11-03 10:00:00');
        $compose->kind = 'compose';
        $compose->save();

        $this->migration()->up();

        $this->assertTrue(AiConversation::whereId($compose->id)->exists(), '生成类会话留在原表');
        $this->assertSame(1, AiMessage::whereConversationId($compose->id)->count());
    }
}
