<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * DooTask Agent：会话、消息、操作审计三张表，并把 ai_assistant_sessions / ai_assistant_feedbacks 迁入。
 * 旧表保留到下个大版本再删除。
 */
class CreateAiAgentTables extends Migration
{
    /** 旧 session_key → 嵌入式用途 */
    private const SCOPES = [
        'chat-message' => 'message',
        'task-create' => 'task',
        'project-create' => 'project',
        'report-edit' => 'report-edit',
        'report-analysis' => 'report-analysis',
        'ai-search' => 'search',
    ];

    public function up()
    {
        if (!Schema::hasTable('ai_conversations')) {
            Schema::create('ai_conversations', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('userid')->default(0)->comment('用户ID');
                $table->string('kind', 20)->default('chat')->comment('chat|compose');
                $table->string('scope', 50)->default('')->comment('嵌入式用途：message|task|project|report-edit|report-analysis|search');
                $table->string('scope_ref', 100)->default('')->comment('嵌入式归属对象ID');
                $table->string('title', 255)->default('')->comment('标题');
                $table->timestamp('last_message_at')->nullable()->comment('最后消息时间');
                $table->integer('message_count')->default(0)->comment('消息数');
                $table->timestamps();
                $table->index(['userid', 'kind', 'last_message_at'], 'idx_user_kind');
                $table->index(['userid', 'scope', 'scope_ref'], 'idx_user_scope');
            });
        }
        if (!Schema::hasTable('ai_messages')) {
            Schema::create('ai_messages', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('conversation_id')->default(0)->comment('会话ID');
                $table->bigInteger('userid')->default(0)->comment('用户ID');
                $table->string('role', 20)->default('user')->comment('user|assistant');
                $table->longText('parts')->nullable()->comment('内容 parts JSON');
                $table->text('page_context')->nullable()->comment('页面上下文引用（user 消息）');
                $table->string('status', 20)->default('done')->comment('pending|streaming|waiting_confirm|done|error|cancelled');
                $table->string('run_id', 64)->default('')->comment('插件 Run ID');
                $table->string('model', 100)->default('')->comment('模型');
                $table->text('usage')->nullable()->comment('token 用量 JSON');
                $table->string('error', 500)->default('')->comment('错误信息');
                $table->string('feedback', 20)->default('')->comment('like|dislike');
                $table->string('feedback_reason', 500)->default('')->comment('反馈原因');
                $table->timestamps();
                $table->index(['conversation_id', 'id'], 'idx_conversation');
                $table->index('run_id', 'idx_run');
            });
        }
        if (!Schema::hasTable('ai_actions')) {
            Schema::create('ai_actions', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('userid')->default(0)->comment('执行身份用户ID');
                $table->bigInteger('message_id')->default(0)->comment('AI 助手消息ID');
                $table->bigInteger('dialog_msg_id')->default(0)->comment('聊天机器人消息ID');
                $table->string('run_id', 64)->default('')->comment('插件 Run ID');
                $table->string('command', 100)->default('')->comment('doo 命令');
                $table->text('args')->nullable()->comment('参数 JSON');
                $table->string('risk', 20)->default('write')->comment('write|danger');
                $table->bigInteger('confirmed_by')->default(0)->comment('确认人');
                $table->boolean('ok')->default(false)->comment('是否成功');
                $table->string('error', 500)->default('')->comment('失败原因');
                $table->text('undo')->nullable()->comment('撤销命令 JSON');
                $table->timestamp('undone_at')->nullable()->comment('撤销时间');
                $table->timestamps();
                $table->index(['userid', 'id'], 'idx_user');
                $table->index('run_id', 'idx_run');
            });
        }

        if (Schema::hasTable('ai_assistant_sessions') && !DB::table('ai_conversations')->exists()) {
            $this->migrateSessions();
        }
    }

    private function migrateSessions(): void
    {
        $feedbacks = [];
        if (Schema::hasTable('ai_assistant_feedbacks')) {
            foreach (DB::table('ai_assistant_feedbacks')->get() as $row) {
                $feedbacks["{$row->userid}:{$row->session_id}:{$row->local_id}"] = $row->feedback;
            }
        }
        $seenScopes = [];
        DB::table('ai_assistant_sessions')->orderByDesc('updated_at')->orderByDesc('id')->chunk(200, function ($sessions) use ($feedbacks, &$seenScopes) {
            foreach ($sessions as $session) {
                $kind = $session->session_key === 'global' ? 'chat' : 'compose';
                $scope = $kind === 'compose' ? (self::SCOPES[$session->session_key] ?? $session->session_key) : '';
                if ($kind === 'compose') {
                    // 嵌入式只保留每个用途最近的一个
                    $scopeKey = "{$session->userid}:{$scope}";
                    if (isset($seenScopes[$scopeKey])) {
                        continue;
                    }
                    $seenScopes[$scopeKey] = true;
                }
                $responses = json_decode($session->data ?: '[]', true) ?: [];
                $images = json_decode($session->images ?: '{}', true) ?: [];
                $rows = [];
                foreach ($responses as $item) {
                    if (!is_array($item) || ($item['role'] ?? '') === 'system') {
                        continue;
                    }
                    $at = !empty($item['createdAt']) ? date('Y-m-d H:i:s', intval($item['createdAt'] / 1000)) : $session->updated_at;
                    $userParts = $this->promptParts((string)($item['prompt'] ?? ''), $images);
                    if ($userParts) {
                        $rows[] = ['role' => 'user', 'parts' => $userParts, 'status' => 'done', 'model' => '', 'feedback' => '', 'error' => '', 'at' => $at];
                    }
                    $output = (string)($item['rawOutput'] ?? '');
                    if ($output !== '' || !empty($item['error'])) {
                        $rows[] = [
                            'role' => 'assistant',
                            'parts' => $this->outputParts($output),
                            'status' => $output === '' ? 'error' : 'done',
                            'model' => mb_substr((string)($item['model'] ?? ''), 0, 100),
                            'feedback' => $feedbacks["{$session->userid}:{$session->session_id}:" . intval($item['localId'] ?? 0)] ?? '',
                            'error' => mb_substr((string)($item['error'] ?? ''), 0, 500),
                            'at' => $at,
                        ];
                    }
                }
                if (!$rows) {
                    continue;
                }
                $conversationId = DB::table('ai_conversations')->insertGetId([
                    'userid' => $session->userid,
                    'kind' => $kind,
                    'scope' => $scope,
                    'scope_ref' => '',
                    'title' => mb_substr((string)$session->title, 0, 255),
                    'last_message_at' => $session->updated_at,
                    'message_count' => count($rows),
                    'created_at' => $session->created_at,
                    'updated_at' => $session->updated_at,
                ]);
                $insert = [];
                foreach ($rows as $row) {
                    $insert[] = [
                        'conversation_id' => $conversationId,
                        'userid' => $session->userid,
                        'role' => $row['role'],
                        'parts' => json_encode($row['parts'], JSON_UNESCAPED_UNICODE),
                        'status' => $row['status'],
                        'model' => $row['model'],
                        'feedback' => $row['feedback'],
                        'error' => $row['error'],
                        'created_at' => $row['at'],
                        'updated_at' => $row['at'],
                    ];
                }
                DB::table('ai_messages')->insert($insert);
            }
        });
    }

    /** 旧 prompt（文本内嵌 [IMG:id]）→ parts */
    private function promptParts(string $prompt, array $images): array
    {
        $parts = [];
        if (preg_match_all('/\[IMG:([^\]]+)\]/', $prompt, $matches)) {
            foreach ($matches[1] as $imageId) {
                if (!empty($images[$imageId])) {
                    $parts[] = ['type' => 'image', 'path' => $images[$imageId]];
                }
            }
        }
        $text = trim(preg_replace('/\[IMG:[^\]]+\]/', '', $prompt));
        if ($text !== '') {
            array_unshift($parts, ['type' => 'text', 'text' => $text]);
        }
        return $parts;
    }

    /** 旧回复（::: reasoning 块 + 正文）→ parts */
    private function outputParts(string $output): array
    {
        $parts = [];
        if (preg_match_all('/:::\s*reasoning\s*([\s\S]*?):::/', $output, $matches)) {
            foreach ($matches[1] as $reasoning) {
                if (trim($reasoning) !== '') {
                    $parts[] = ['type' => 'reasoning', 'text' => trim($reasoning)];
                }
            }
        }
        $text = trim(preg_replace('/:::\s*reasoning[\s\S]*?:::/', '', $output));
        if ($text !== '') {
            $parts[] = ['type' => 'text', 'text' => $text];
        }
        return $parts;
    }

    public function down()
    {
        Schema::dropIfExists('ai_actions');
        Schema::dropIfExists('ai_messages');
        Schema::dropIfExists('ai_conversations');
    }
}
