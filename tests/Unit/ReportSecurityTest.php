<?php

namespace Tests\Unit;

use App\Models\Report;
use App\Models\ReportLink;
use App\Models\ReportReceive;
use App\Models\User;
use App\Models\UserDevice;
use App\Module\Doo;
use App\Module\MsgTool;
use App\Module\ReportTemplate;
use App\Services\RequestContext;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Events\Dispatcher;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class ReportSecurityTest extends TestCase
{
    use DatabaseTransactions;

    private $originalDispatcher;

    protected function setUp(): void
    {
        parent::setUp();
        config(['cache.default' => 'array']);
        $this->originalDispatcher = Model::getEventDispatcher();
        // 测试数据不触发无关的搜索同步和 Swoole 任务
        Model::setEventDispatcher(new Dispatcher(app()));
        RequestContext::clean();
    }

    protected function tearDown(): void
    {
        RequestContext::clean();
        Model::setEventDispatcher($this->originalDispatcher);
        parent::tearDown();
    }

    /**
     * @return array{0: User, 1: string}
     */
    private function createUserWithToken(string $prefix, array $overrides = []): array
    {
        $encrypt = bin2hex(random_bytes(3));
        $user = User::createInstance(array_merge([
            'email' => uniqid($prefix . '_', true) . '@test.local',
            'nickname' => $prefix . '用户',
            'encrypt' => $encrypt,
            'password' => md5('secret_' . $encrypt),
            'tel' => '13800138000',
            'last_ip' => '203.0.113.10',
            'last_at' => Carbon::now(),
            'line_ip' => '203.0.113.11',
            'created_ip' => '203.0.113.12',
            'identity' => 'normal',
        ], $overrides));
        $user->save();

        $token = Doo::tokenEncode($user->userid, $user->email, $user->encrypt, 1);
        UserDevice::record($token);
        return [$user, $token];
    }

    private function createReportRecord(User $author, string $type = Report::WEEKLY, ?string $sign = null, array $receivers = []): Report
    {
        $report = Report::createInstance([
            'title' => '测试汇报_' . uniqid(),
            'type' => $type,
            'userid' => $author->userid,
            'sign' => $sign ?? Report::generateSign($type, 0, null, $author),
            'content' => htmlspecialchars('<p>测试内容</p>'),
        ]);
        $report->save();

        foreach ($receivers as $receiver) {
            $receive = ReportReceive::createInstance([
                'rid' => $report->id,
                'userid' => $receiver->userid,
                'receive_at' => Carbon::now()->toDateTimeString(),
                'read' => 0,
            ]);
            $receive->save();
        }

        return $report;
    }

    public function test_user_serialization_hides_password_and_encrypt_while_keeping_property_access(): void
    {
        [$user] = $this->createUserWithToken('sec_hidden');

        // PHP 内部属性访问不受 $hidden 影响
        $this->assertNotEmpty($user->password);
        $this->assertNotEmpty($user->encrypt);

        // toArray / JSON 序列化必须隐藏敏感字段
        $array = $user->toArray();
        $this->assertArrayNotHasKey('password', $array);
        $this->assertArrayNotHasKey('encrypt', $array);

        $decoded = json_decode($user->toJson(), true);
        $this->assertIsArray($decoded);
        $this->assertArrayNotHasKey('password', $decoded);
        $this->assertArrayNotHasKey('encrypt', $decoded);

        // 仅查部分字段（不含 email）时，nickname accessor 不应触发 PHP 8.4 null 弃用警告
        $partial = User::select(['userid', 'nickname', 'userimg'])->whereUserid($user->userid)->first();
        $this->assertNotNull($partial);
        $this->assertSame($user->nickname, $partial->nickname);
    }

    public function test_receives_user_relation_restricts_selected_fields_and_hides_sensitive_columns(): void
    {
        [$author] = $this->createUserWithToken('rep_author');
        [$receiver] = $this->createUserWithToken('rep_receiver');
        $report = $this->createReportRecord($author, Report::WEEKLY, null, [$receiver]);

        $loaded = Report::with(['receivesUser'])->find($report->id);
        $this->assertNotNull($loaded);

        $serialized = $loaded->toArray();
        $this->assertSame([$receiver->userid], $serialized['receives']);
        $this->assertCount(1, $serialized['receives_user']);

        $receiverData = $serialized['receives_user'][0];
        $this->assertSame($receiver->userid, $receiverData['userid']);
        $this->assertSame($receiver->nickname, $receiverData['nickname']);
        $this->assertSame(0, (int)$receiverData['pivot']['read']);
        $this->assertArrayHasKey('receive_at', $receiverData['pivot']);

        foreach (['password', 'encrypt', 'email', 'tel', 'last_ip', 'last_at', 'line_ip', 'created_ip'] as $sensitive) {
            $this->assertArrayNotHasKey($sensitive, $receiverData, "receives_user 不应暴露字段 {$sensitive}");
        }
    }

    public function test_detail_enforces_access_control_by_id_and_preserves_share_code_access(): void
    {
        [$author, $authorToken] = $this->createUserWithToken('detail_author');
        [$receiver, $receiverToken] = $this->createUserWithToken('detail_receiver');
        [$outsider, $outsiderToken] = $this->createUserWithToken('detail_outsider');

        $report = $this->createReportRecord($author, Report::WEEKLY, null, [$receiver]);

        // 非提交人且非接收人：按 id 查询被拒绝
        RequestContext::clean();
        $this->getJson('/api/report/detail?id=' . $report->id, ['token' => $outsiderToken])
            ->assertOk()
            ->assertJsonPath('ret', 0)
            ->assertJsonPath('msg', '无权访问该工作汇报');

        // 提交人本人：允许查看
        RequestContext::clean();
        $this->getJson('/api/report/detail?id=' . $report->id, ['token' => $authorToken])
            ->assertOk()
            ->assertJsonPath('ret', 1)
            ->assertJsonPath('data.id', $report->id);

        // 接收人：允许查看、自动标记已读，且 receives_user 不泄露敏感字段
        RequestContext::clean();
        $receiverResp = $this->getJson('/api/report/detail?id=' . $report->id, ['token' => $receiverToken])
            ->assertOk()
            ->assertJsonPath('ret', 1)
            ->assertJsonPath('data.id', $report->id);
        $receivesUser = $receiverResp->json('data.receives_user.0');
        $this->assertIsArray($receivesUser);
        $this->assertArrayNotHasKey('password', $receivesUser);
        $this->assertArrayNotHasKey('encrypt', $receivesUser);
        $this->assertArrayNotHasKey('email', $receivesUser);
        $this->assertArrayNotHasKey('last_ip', $receivesUser);

        $pivotRead = ReportReceive::whereRid($report->id)->whereUserid($receiver->userid)->value('read');
        $this->assertSame(1, (int)$pivotRead);

        // 分享码 code 分支：已登录的任意用户凭有效 code 仍可查看，并递增访问次数
        $linkInfo = ReportLink::generateLink($report->id, $author->userid);
        RequestContext::clean();
        $shareResp = $this->getJson('/api/report/detail?code=' . urlencode($linkInfo['code']), ['token' => $outsiderToken])
            ->assertOk()
            ->assertJsonPath('ret', 1)
            ->assertJsonPath('data.id', $report->id)
            ->assertJsonPath('data.report_link.code', $linkInfo['code']);
        $shareReceiver = $shareResp->json('data.receives_user.0');
        $this->assertIsArray($shareReceiver);
        $this->assertArrayNotHasKey('password', $shareReceiver);
        $this->assertArrayNotHasKey('encrypt', $shareReceiver);
        $this->assertSame(1, (int)ReportLink::whereCode($linkInfo['code'])->value('num'));
    }

    public function test_read_validates_ids_filters_unauthorized_reports_and_allows_author(): void
    {
        [$author, $authorToken] = $this->createUserWithToken('read_author');
        [$receiver, $receiverToken] = $this->createUserWithToken('read_receiver');
        [$outsider, $outsiderToken] = $this->createUserWithToken('read_outsider');

        $authorReport = $this->createReportRecord($author, Report::WEEKLY, null, [$receiver]);
        $outsiderReport = $this->createReportRecord($outsider, Report::DAILY);

        // 非法参数与空数组被拒绝
        RequestContext::clean();
        $this->postJson('/api/report/read', ['ids' => []], ['token' => $receiverToken])
            ->assertOk()
            ->assertJsonPath('ret', 0);

        RequestContext::clean();
        $this->postJson('/api/report/read', ['ids' => 'not-an-id'], ['token' => $receiverToken])
            ->assertOk()
            ->assertJsonPath('ret', 0);

        // 超过 100 条限制被拒绝
        RequestContext::clean();
        $this->postJson('/api/report/read', ['ids' => range(1, 101)], ['token' => $receiverToken])
            ->assertOk()
            ->assertJsonPath('ret', 0)
            ->assertJsonPath('msg', '最多只能操作100条数据');

        // 无权用户请求他人汇报：返回空数组，不泄露任何汇报数据，不改动他人已读状态
        RequestContext::clean();
        $this->postJson('/api/report/read', ['ids' => [$authorReport->id, 'invalid']], ['token' => $outsiderToken])
            ->assertOk()
            ->assertJsonPath('ret', 1)
            ->assertJsonCount(0, 'data');
        $this->assertSame(0, (int)ReportReceive::whereRid($authorReport->id)->whereUserid($receiver->userid)->value('read'));

        // 提交人打开自己发送的汇报调用 report/read：放行不报错，且不篡改接收人未读状态
        RequestContext::clean();
        $this->postJson('/api/report/read', ['ids' => [$authorReport->id]], ['token' => $authorToken])
            ->assertOk()
            ->assertJsonPath('ret', 1)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $authorReport->id);
        $this->assertSame(0, (int)ReportReceive::whereRid($authorReport->id)->whereUserid($receiver->userid)->value('read'));

        // 接收人混传有权与无权 ID：仅返回有权汇报，并仅将当前用户置为已读
        RequestContext::clean();
        $this->postJson('/api/report/read', ['ids' => [$authorReport->id, $outsiderReport->id, 'bad']], ['token' => $receiverToken])
            ->assertOk()
            ->assertJsonPath('ret', 1)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $authorReport->id);
        $this->assertSame(1, (int)ReportReceive::whereRid($authorReport->id)->whereUserid($receiver->userid)->value('read'));
    }

    public function test_store_blocks_cross_user_edit_and_sign_spoofing_and_handles_empty_receive(): void
    {
        [$author, $authorToken] = $this->createUserWithToken('store_author');
        [$attacker, $attackerToken] = $this->createUserWithToken('store_attacker');

        // 1. 不传 receive（为空）新建周报：不报未定义 receive_content 错误
        RequestContext::clean();
        $createResp = $this->postJson('/api/report/store', [
            'id' => 0,
            'title' => '作者周报',
            'type' => Report::WEEKLY,
            'content' => '<p>初始内容</p>',
            'offset' => 0,
        ], ['token' => $authorToken])->assertOk()->assertJsonPath('ret', 1);
        $reportId = (int)$createResp->json('data.id');
        $this->assertGreaterThan(0, $reportId);

        // 2. 越权编辑他人汇报：必须拒绝且原记录不被篡改
        RequestContext::clean();
        $this->postJson('/api/report/store', [
            'id' => $reportId,
            'title' => '被篡改标题',
            'type' => Report::WEEKLY,
            'content' => '<p>恶意内容</p>',
            'receive' => [],
            'offset' => 0,
        ], ['token' => $attackerToken])
            ->assertOk()
            ->assertJsonPath('ret', 0)
            ->assertJsonPath('msg', '无权修改该工作汇报');

        $fresh = Report::find($reportId);
        $this->assertNotNull($fresh);
        $this->assertSame('作者周报', $fresh->title);

        // 3. 作者本人编辑自己的汇报（空 receive 数组）：正常保存
        RequestContext::clean();
        $this->postJson('/api/report/store', [
            'id' => $reportId,
            'title' => '作者更新周报',
            'type' => Report::WEEKLY,
            'content' => '<p>更新内容</p>',
            'receive' => [],
            'offset' => 0,
        ], ['token' => $authorToken])
            ->assertOk()
            ->assertJsonPath('ret', 1)
            ->assertJsonPath('data.title', '作者更新周报');

        // 4. 新建分支伪造他人 sign：服务端忽略伪造 sign，按当前用户生成 sign，无法抢占受害者周期槽位
        $victimDailySign = Report::generateSign(Report::DAILY, 0, null, $author);
        $attackerDailySign = Report::generateSign(Report::DAILY, 0, null, $attacker);
        RequestContext::clean();
        $spoofResp = $this->postJson('/api/report/store', [
            'id' => 0,
            'sign' => $victimDailySign,
            'title' => '攻击者伪造sign日报',
            'type' => Report::DAILY,
            'content' => '<p>内容</p>',
            'offset' => 0,
        ], ['token' => $attackerToken])->assertOk()->assertJsonPath('ret', 1);
        $this->assertSame($attackerDailySign, $spoofResp->json('data.sign'));

        // 同周期重复提交被拒绝（即使客户端再次篡改 sign）
        RequestContext::clean();
        $this->postJson('/api/report/store', [
            'id' => 0,
            'sign' => '999999999',
            'title' => '重复提交日报',
            'type' => Report::DAILY,
            'content' => '<p>重复内容</p>',
            'offset' => 0,
        ], ['token' => $attackerToken])
            ->assertOk()
            ->assertJsonPath('ret', 0)
            ->assertJsonPath('msg', '请勿重复提交工作汇报');

        // 受害者仍可正常生成模板与提交本周期日报
        $victimTpl = ReportTemplate::build($author, Report::DAILY, 0);
        $this->assertArrayNotHasKey('id', $victimTpl);

        // 即使库里存在同 sign 的他人历史记录，ReportTemplate 的 whereUserid 也能隔离
        $legacyCollision = $this->createReportRecord($attacker, Report::DAILY, $victimDailySign);
        $this->assertNotNull($legacyCollision);
        $victimTplAfterLegacy = ReportTemplate::build($author, Report::DAILY, 0);
        $this->assertArrayNotHasKey('id', $victimTplAfterLegacy);

        RequestContext::clean();
        $this->postJson('/api/report/store', [
            'id' => 0,
            'sign' => $victimDailySign,
            'title' => '作者日报',
            'type' => Report::DAILY,
            'content' => '<p>作者日报内容</p>',
            'offset' => 0,
        ], ['token' => $authorToken])->assertOk()->assertJsonPath('ret', 1);
    }

    public function test_share_escapes_leave_message_and_preserves_plain_text(): void
    {
        // 普通纯文本转为单段落 <p>...</p>
        $this->assertSame('<p>请查收本周周报</p>', MsgTool::formatLeaveMessage('请查收本周周报'));

        // 多行纯文本按换行拆分为多个 <p>...</p> 段落
        $this->assertSame(
            '<p>第一行</p><p>第二行</p><p>第三行</p>',
            MsgTool::formatLeaveMessage("第一行\n第二行\r\n第三行")
        );

        // XSS payload 被安全转义
        $xss = '<script>alert(1)</script><img src=x onerror=alert("xss")>';
        $escaped = MsgTool::formatLeaveMessage($xss);
        $this->assertStringNotContainsString('<script>', $escaped);
        $this->assertStringNotContainsString('<img', $escaped);
        $this->assertSame(
            '<p>&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(&quot;xss&quot;)&gt;</p>',
            $escaped
        );

        // 空值、纯空白或非法非标量输入安全返回空字符串
        $this->assertSame('', MsgTool::formatLeaveMessage(''));
        $this->assertSame('', MsgTool::formatLeaveMessage('   '));
        $this->assertSame('', MsgTool::formatLeaveMessage(null));
        $this->assertSame('', MsgTool::formatLeaveMessage(['nested']));
    }

    public function test_store_allows_own_cross_period_sign_blocks_spoofed_sign_and_sanitizes_nested_receive(): void
    {
        [$author, $authorToken] = $this->createUserWithToken('s12_author');
        [$receiver] = $this->createUserWithToken('s12_receiver');

        // 1. 跨日 AI 汇报草稿卡：客户端传入合法的本人历史日期 sign（{userid}{8位日期}），服务端保留该 sign
        $yesterdaySign = $author->userid . Carbon::yesterday()->format('Ymd');
        RequestContext::clean();
        $crossDayResp = $this->postJson('/api/report/store', [
            'id' => 0,
            'sign' => $yesterdaySign,
            'title' => '昨日 AI 补交日报',
            'type' => Report::DAILY,
            'content' => '<p>昨日日报内容</p>',
            'offset' => 0,
        ], ['token' => $authorToken])->assertOk()->assertJsonPath('ret', 1);
        $this->assertSame($yesterdaySign, $crossDayResp->json('data.sign'));

        // 同一跨日 sign 重复提交被拦截
        RequestContext::clean();
        $this->postJson('/api/report/store', [
            'id' => 0,
            'sign' => $yesterdaySign,
            'title' => '重复补交昨日日报',
            'type' => Report::DAILY,
            'content' => '<p>重复内容</p>',
            'offset' => 0,
        ], ['token' => $authorToken])
            ->assertOk()
            ->assertJsonPath('ret', 0)
            ->assertJsonPath('msg', '请勿重复提交工作汇报');

        // 2. 跨周 AI 汇报草稿卡：兼容 5 位（如第 1 周）与 6 位（如第 51 周）周次后缀
        $week1Sign = $author->userid . '20261';
        RequestContext::clean();
        $week1Resp = $this->postJson('/api/report/store', [
            'id' => 0,
            'sign' => $week1Sign,
            'title' => '第1周周报',
            'type' => Report::WEEKLY,
            'content' => '<p>第1周内容</p>',
            'offset' => 0,
        ], ['token' => $authorToken])->assertOk()->assertJsonPath('ret', 1);
        $this->assertSame($week1Sign, $week1Resp->json('data.sign'));

        $week51Sign = $author->userid . '202651';
        RequestContext::clean();
        $week51Resp = $this->postJson('/api/report/store', [
            'id' => 0,
            'sign' => $week51Sign,
            'title' => '第51周周报',
            'type' => Report::WEEKLY,
            'content' => '<p>第51周内容</p>',
            'offset' => 0,
        ], ['token' => $authorToken])->assertOk()->assertJsonPath('ret', 1);
        $this->assertSame($week51Sign, $week51Resp->json('data.sign'));

        // 3. 非法/嵌套数组 sign 与嵌套数组 receive：不触发 PHP Warning/500，sign 回退服务端生成，receive 清洗后仅保留合法接收人
        $expectedTodaySign = Report::generateSign(Report::DAILY, 0, null, $author);
        RequestContext::clean();
        $nestedResp = $this->postJson('/api/report/store', [
            'id' => 0,
            'sign' => ['nested_attack'],
            'title' => '嵌套参数清洗测试',
            'type' => Report::DAILY,
            'content' => '<p>内容</p>',
            'receive' => [[1, 2], 'not-a-user', $receiver->userid, $author->userid],
            'offset' => 0,
        ], ['token' => $authorToken])->assertOk()->assertJsonPath('ret', 1);
        $this->assertSame($expectedTodaySign, $nestedResp->json('data.sign'));
        $savedId = (int) $nestedResp->json('data.id');
        $savedReceivers = ReportReceive::whereRid($savedId)->pluck('userid')->map(fn($v) => intval($v))->all();
        $this->assertSame([(int) $receiver->userid], $savedReceivers);
    }
}
