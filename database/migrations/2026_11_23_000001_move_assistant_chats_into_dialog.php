<?php

use App\Models\AiConversation;
use App\Models\AiMessage;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Module\AiEmployee\ConversationImport;
use App\Module\AiEmployee\EmployeeService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * AI 助手浮窗并进私聊
 *
 * - 分段加最近活动时间 last_at（分段列表排序、浮窗“2 小时内续上”用），按分段里最后一条消息回填
 * - 浮窗的旧会话（ai_conversations.kind = chat）逐个搬成成员和 AI 助手私聊里的分段，原来的时间、标题、图片、步骤、卡片都保留；
 *   直接写库：不触发回复、推送、未读、AI 起标题，不改会话列表的排序和隐藏状态；搬完的旧记录删除（图片文件不删，新消息还在用）
 * - AI 助手加上「系统管理」技能
 * - 可以重复执行：已经搬过的会话不在旧表里了；账号已删除的成员的旧会话原样留着
 */
class MoveAssistantChatsIntoDialog extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('web_socket_dialog_sessions', 'last_at')) {
            Schema::table('web_socket_dialog_sessions', function (Blueprint $table) {
                $table->timestamp('last_at')->nullable()->after('title')->index()->comment('最后一条消息时间');
            });
        }
        $prefix = DB::getTablePrefix();
        DB::statement("UPDATE `{$prefix}web_socket_dialog_sessions` s SET s.`last_at` = (
            SELECT MAX(m.`created_at`) FROM `{$prefix}web_socket_dialog_msgs` m WHERE m.`session_id` = s.`id` AND m.`deleted_at` IS NULL
        ) WHERE s.`last_at` IS NULL");

        $this->addAdminSkill();
        $this->moveChats();
    }

    public function down(): void
    {
        // 搬进私聊的会话不再搬回去
    }

    private function addAdminSkill(): void
    {
        $row = DB::table('ai_employees')->where('preset', 'assistant')->first();
        if (!$row) {
            return; // 业务层补建 AI 助手时自带
        }
        $skills = json_decode((string)$row->skills, true) ?: [];
        if (!in_array('admin', $skills, true)) {
            $skills[] = 'admin';
            DB::table('ai_employees')->where('id', $row->id)->update(['skills' => json_encode(array_values($skills))]);
        }
    }

    private function moveChats(): void
    {
        $userids = DB::table('ai_conversations')->where('kind', 'chat')->distinct()->pluck('userid');
        if ($userids->isEmpty()) {
            return;
        }
        $assistant = EmployeeService::ensureAssistant();
        $bot = $assistant ? User::whereUserid($assistant->userid)->first() : null;
        if (!$bot) {
            throw new RuntimeException('AI 助手账号不存在，无法迁移浮窗会话');
        }
        foreach ($userids as $userid) {
            $user = User::whereUserid($userid)->first();
            if (!$user) {
                continue;
            }
            $dialog = WebSocketDialog::checkUserDialog($user, $bot->userid);
            AiConversation::whereUserid($userid)->whereKind('chat')->orderBy('id')->chunkById(50, function ($list) use ($dialog, $bot) {
                foreach ($list as $conversation) {
                    DB::transaction(function () use ($conversation, $dialog, $bot) {
                        ConversationImport::import($conversation, $dialog, intval($bot->userid));
                        AiMessage::whereConversationId($conversation->id)->delete();
                        $conversation->delete();
                    });
                }
            });
        }
    }
}
