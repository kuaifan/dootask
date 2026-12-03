<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\User;
use App\Module\AiEmployee\EmployeeQuota;
use App\Module\AiEmployee\Usage;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AiUsageTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        DB::table('ai_usage_daily')->delete();
    }

    private function employee(int $limit, array $rules = []): AiEmployee
    {
        return AiEmployee::createInstance(['userid' => 900, 'run_limit' => $limit, 'run_limit_rules' => $rules]);
    }

    public function test_limit_rules_pick_the_most_generous_match(): void
    {
        $employee = $this->employee(10, [
            ['departments' => [3], 'userids' => [], 'limit' => 30],
            ['departments' => [], 'userids' => [8], 'limit' => 50],
            ['departments' => [5], 'userids' => [], 'limit' => 0],
        ]);
        $this->assertSame(10, EmployeeQuota::limitFor($employee, 9, [4]));
        $this->assertSame(30, EmployeeQuota::limitFor($employee, 9, [3]));
        $this->assertSame(50, EmployeeQuota::limitFor($employee, 8, [3]));
        $this->assertSame(0, EmployeeQuota::limitFor($employee, 8, [3, 5]));
        $this->assertSame(0, EmployeeQuota::limitFor($this->employee(0), 8, []));
    }

    public function test_rules_can_be_stricter_than_default(): void
    {
        $employee = $this->employee(0, [['departments' => [3], 'userids' => [], 'limit' => 5]]);
        $this->assertSame(5, EmployeeQuota::limitFor($employee, 9, [3]));
        $this->assertSame(0, EmployeeQuota::limitFor($employee, 9, [4]));
    }

    public function test_tokens_from_plugin_and_openai_usage(): void
    {
        $this->assertSame(30, Usage::tokens(['input_tokens' => 10, 'output_tokens' => 20]));
        $this->assertSame(7, Usage::tokens(['prompt_tokens' => 3, 'completion_tokens' => 4, 'total_tokens' => 7]));
        $this->assertSame(0, Usage::tokens(null));
    }

    public function test_run_is_recorded_once_at_terminal_status(): void
    {
        $runId = 'test-' . uniqid();
        $meta = ['feature' => Usage::PRIVATE, 'employee' => 900, 'initiator' => 8];
        Usage::recordRun(['run_id' => $runId, 'status' => 'running', 'usage' => ['input_tokens' => 5]], $meta);
        Usage::recordRun(['run_id' => $runId, 'status' => 'done', 'usage' => ['input_tokens' => 5, 'output_tokens' => 5]], $meta);
        Usage::recordRun(['run_id' => $runId, 'status' => 'done', 'usage' => ['input_tokens' => 5, 'output_tokens' => 5]], $meta);
        Usage::recordRun(['run_id' => 'test-' . uniqid(), 'status' => 'done'], ['employee' => 900]);

        $summary = Usage::summary(7);
        $this->assertSame(1, $summary['runs']);
        $this->assertSame(10, $summary['tokens']);
    }

    public function test_summary_groups_by_feature_employee_member_and_limited(): void
    {
        Usage::record(Usage::PRIVATE, 900, 8, 100);
        Usage::record(Usage::PRIVATE, 900, 8, 50);
        Usage::record(Usage::GROUP, 901, 9, 10);
        Usage::record(Usage::TRANSLATE, 0, 0, 5);
        Usage::record(Usage::PRIVATE, 900, 9, 0, true);
        Usage::record(Usage::PRIVATE, 900, 9, 0, true);
        Usage::record('unknown', 900, 8, 1000);

        $summary = Usage::summary(7);
        $this->assertSame(7, $summary['days']);
        $this->assertCount(7, $summary['trend']);
        $this->assertSame(Carbon::today()->toDateString(), end($summary['trend'])['date']);
        $this->assertSame(4, $summary['runs']);
        $this->assertSame(165, $summary['tokens']);
        $this->assertSame(2, $summary['members']);
        $this->assertSame([
            ['feature' => 'private', 'runs' => 2, 'tokens' => 150],
            ['feature' => 'group', 'runs' => 1, 'tokens' => 10],
            ['feature' => 'translate', 'runs' => 1, 'tokens' => 5],
        ], $summary['features']);
        $this->assertSame([900, 901], array_column($summary['employees'], 'userid'));
        $this->assertSame([8, 9], array_column($summary['users'], 'userid'));
        $this->assertSame([['userid' => 9, 'employee' => 900, 'times' => 2, 'days' => 1, 'last_date' => Carbon::today()->toDateString()]], $summary['limited']);
    }

    public function test_used_up_is_rejected_before_asking(): void
    {
        $employee = $this->employee(1);
        $user = (new User())->forceFill(['userid' => 8, 'department' => '']);
        EmployeeQuota::assertLeft($employee, $user, Usage::FLOATER);
        $quota = EmployeeQuota::take($employee, $user, Usage::FLOATER);
        $this->assertSame(0, $quota['left']);
        try {
            EmployeeQuota::assertLeft($employee, $user, Usage::FLOATER);
            $this->fail('should be rejected');
        } catch (ApiException) {
            $this->assertSame(1, Usage::summary(7)['limited'][0]['times']);
        } finally {
            EmployeeQuota::giveBack($quota['key']);
        }
    }

    public function test_summary_days_falls_back_to_30(): void
    {
        $this->assertCount(30, Usage::summary(12)['trend']);
    }
}
