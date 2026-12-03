<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Models\AiTaskAssignment;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\User;
use App\Module\AiTask\TaskWork;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class AiTaskTest extends TestCase
{
    use DatabaseTransactions;

    private const TASK = 990000201;

    private static function work(string $method, mixed ...$args): mixed
    {
        $ref = new \ReflectionMethod(TaskWork::class, $method);
        return $ref->invoke(null, ...$args);
    }

    private function assignment(string $status, int $taskId = self::TASK): AiTaskAssignment
    {
        $row = AiTaskAssignment::createInstance([
            'task_id' => $taskId, 'project_id' => 1, 'employee_userid' => 2, 'userid' => 1,
            'status' => $status, 'round' => 1, 'run_id' => 'run-1',
        ]);
        $row->save();
        return $row->refresh();
    }

    public function test_file_name(): void
    {
        $this->assertSame('竞品调研.md', self::work('fileName', '竞品调研', 1));
        $this->assertSame('a b c v2.md', self::work('fileName', 'a/b:c', 2));
        $this->assertSame('document.md', self::work('fileName', '  ', 1));
        $this->assertSame(str_repeat('长', 60) . '.md', self::work('fileName', str_repeat('长', 80), 1));
    }

    public function test_markdown_escapes_html(): void
    {
        $html = self::work('markdown', "**结论**\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))");
        $this->assertStringContainsString('<strong>结论</strong>', $html);
        $this->assertStringNotContainsString('<script>', $html);
        $this->assertStringNotContainsString('javascript:', $html);
    }

    public function test_mentions_join_the_first_paragraph(): void
    {
        $html = self::work('addressed', [990000299], "<p>做完了</p>\n<p>第二段</p>");
        $this->assertStringStartsWith('<p><span class="mention user" data-id="990000299">', $html);
        $this->assertStringContainsString('</span> 做完了</p>', $html);
        $this->assertStringEndsWith('</span> </p><ul><li>x</li></ul>', self::work('addressed', [990000299], '<ul><li>x</li></ul>'));
    }

    public function test_next_only_from_expected_status(): void
    {
        $row = $this->assignment(AiTaskAssignment::WORKING);
        foreach ([TaskWork::REVISE, TaskWork::START] as $mode) {
            try {
                TaskWork::next($row, $mode, '');
                $this->fail('working 时不能再改改或重试');
            } catch (ApiException $e) {
                $this->assertSame('状态已变化，请刷新后重试', $e->getMessage());
            }
        }
        $this->assertSame(1, $row->refresh()->round);
    }

    public function test_complete_ignores_stale_runs(): void
    {
        $row = $this->assignment(AiTaskAssignment::WORKING);
        $meta = ['type' => 'task', 'assignment' => $row->id];
        TaskWork::complete(['run_id' => 'run-1', 'status' => 'running'], $meta);
        TaskWork::complete(['run_id' => 'run-old', 'status' => 'done', 'task' => ['status' => 'done', 'document' => 'x']], $meta);
        $this->assertSame(AiTaskAssignment::WORKING, $row->refresh()->status);

        $review = $this->assignment(AiTaskAssignment::REVIEW, self::TASK + 1);
        TaskWork::complete(['run_id' => 'run-1', 'status' => 'error'], ['type' => 'task', 'assignment' => $review->id]);
        $this->assertSame(AiTaskAssignment::REVIEW, $review->refresh()->status);
    }

    public function test_complete_drops_rows_of_deleted_tasks(): void
    {
        $row = $this->assignment(AiTaskAssignment::WORKING);
        TaskWork::complete(['run_id' => 'run-1', 'status' => 'done'], ['type' => 'task', 'assignment' => $row->id]);
        $this->assertNull(AiTaskAssignment::find($row->id));
    }

    public function test_reply_only_in_task_dialogs(): void
    {
        $dialog = (new WebSocketDialog())->forceFill(['id' => 990000202, 'type' => 'group', 'group_type' => 'project']);
        $msg = (new WebSocketDialogMsg())->forceFill(['id' => 1, 'dialog_id' => 990000202, 'userid' => 1]);
        $bot = (new User())->forceFill(['userid' => 2]);
        $this->assertFalse(TaskWork::onReply($msg, $dialog, $bot));
        $dialog->group_type = 'task';
        $this->assertFalse(TaskWork::onReply($msg, $dialog, $bot));
    }
}
