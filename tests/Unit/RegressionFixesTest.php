<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Models\AppBadge;
use App\Models\Report;
use App\Models\User;
use App\Models\UserAppSort;
use App\Models\UserDevice;
use App\Module\Apps;
use App\Module\AppToken;
use App\Module\Badge;
use App\Module\Base;
use App\Module\Doo;
use App\Module\PluginSearch;
use App\Module\ReportTemplate;
use App\Services\RequestContext;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Events\Dispatcher;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Facade;
use Symfony\Component\Yaml\Yaml;
use Tests\TestCase;

class RegressionFixesTest extends TestCase
{
    use DatabaseTransactions;

    private const FAKE_APP_ID = '__test_reg_crm__';
    private const BROKEN_APP_ID = '__test_reg_broken__';
    private const FAKE_SECRET = 'reg-secret-0123456789abcdef0123456789abcdef';

    private $originalDispatcher;

    protected function setUp(): void
    {
        parent::setUp();
        config(['cache.default' => 'array']);
        $this->originalDispatcher = Model::getEventDispatcher();
        Model::setEventDispatcher(new Dispatcher(app()));
        RequestContext::clean();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        RequestContext::clean();
        $this->removeDir(base_path('docker/appstore/config/' . self::FAKE_APP_ID));
        $this->removeDir(base_path('docker/appstore/apps/' . self::FAKE_APP_ID));
        $this->removeDir(base_path('docker/appstore/config/' . self::BROKEN_APP_ID));
        $this->removeDir(base_path('docker/appstore/apps/' . self::BROKEN_APP_ID));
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

    private function installFakeApp(): void
    {
        $cfgDir = base_path('docker/appstore/config/' . self::FAKE_APP_ID);
        $pkgDir = base_path('docker/appstore/apps/' . self::FAKE_APP_ID . '/1.0.0');
        @mkdir($cfgDir, 0775, true);
        @mkdir($pkgDir, 0775, true);

        file_put_contents($cfgDir . '/config.yml', Yaml::dump([
            'status' => 'installed',
            'install_version' => '1.0.0',
            'install_num' => 1,
            'install_at' => '2026-12-30 00:00:00',
            'app_secret' => self::FAKE_SECRET,
        ], 4, 2));

        file_put_contents($pkgDir . '/config.yml', Yaml::dump([
            'name' => 'Test CRM',
            'permissions' => ['users/lists'],
            'service_permissions' => ['system/setting/aibot'],
            'menu_items' => [
                [
                    'key' => 'main',
                    'label' => 'CRM',
                    'visible_to' => 'all',
                    'badge_clear_on_open' => true,
                ],
            ],
            'search' => [
                [
                    'key' => 'default',
                    'name' => 'CRM',
                    'endpoint' => 'apps/' . self::FAKE_APP_ID . '/api/search',
                    'visible_to' => 'all',
                ],
            ],
        ], 4, 2));

        RequestContext::clean();
    }

    private function removeDir(string $dir): void
    {
        if (!is_dir($dir)) {
            return;
        }
        $items = array_diff(scandir($dir) ?: [], ['.', '..']);
        foreach ($items as $item) {
            $path = $dir . '/' . $item;
            is_dir($path) ? $this->removeDir($path) : @unlink($path);
        }
        @rmdir($dir);
    }

    private function bindRequest(array $query = []): void
    {
        $request = Request::create('/api/test', 'GET', $query);
        $this->app->instance('request', $request);
        Facade::clearResolvedInstance('request');
    }

    // -------------------------------------------------------------------------
    // BUG-01 & BUG-04: Base::getPaginate + SearchController::plugin
    // -------------------------------------------------------------------------

    public function test_get_paginate_handles_normal_and_malformed_inputs_safely(): void
    {
        // 正常整数与数字字符串（含边界与历史 0/-5 语义）
        $validCases = [
            ['1', 1],
            [1, 1],
            ['10', 10],
            [10, 10],
            [' 25 ', 25],
            ['50', 50],
            ['100', 50], // 超过 max 钳制到 50
            ['0', 20],   // 兼容 Base::nullShow，0/'0' 回退默认值
            [0, 20],
            ['-5', 1],   // 负数钳制到 1
            [-5, 1],
        ];
        foreach ($validCases as [$input, $expected]) {
            $this->bindRequest(['take' => $input]);
            $result = Base::getPaginate(50, 20, 'take');
            $this->assertIsInt($result);
            $this->assertSame($expected, $result, 'Input: ' . var_export($input, true));
        }

        // 缺失参数回退默认值
        $this->bindRequest([]);
        $this->assertSame(20, Base::getPaginate(50, 20, 'take'));

        // 非法字符串/混合字符串/数组/布尔/溢出值均安全回退到默认值
        $invalidInputs = ['10abc', 'abc', ['5'], '', '   ', true, false, '1e500'];
        foreach ($invalidInputs as $input) {
            $this->bindRequest(['take' => $input]);
            $result = Base::getPaginate(50, 10, 'take');
            $this->assertIsInt($result);
            $this->assertSame(10, $result, 'Invalid input: ' . var_export($input, true));
        }

        // 超大数字字符串安全钳制到 max，不发生整型溢出
        $this->bindRequest(['take' => '99999999999999999999999999']);
        $this->assertSame(50, Base::getPaginate(50, 10, 'take'));
    }

    public function test_search_plugin_endpoint_handles_malformed_take_and_array_params_without_500(): void
    {
        [, $token] = $this->createUserWithToken('search_bug04');

        // 混合字符串 / 非数字 take 不再触发 TypeError 500
        foreach (['10abc', 'abc'] as $badTake) {
            $resp = $this->withHeaders(['Token' => $token])
                ->get('/api/search/plugin?appid=nonexistent&key=hello&take=' . urlencode($badTake));
            $resp->assertStatus(200)
                ->assertJsonPath('ret', 1)
                ->assertJsonPath('data.entries', []);
        }

        // 数组形态参数与多值 Language header 不再触发 Array to string conversion 或字面量 "Array"
        $resp = $this->withHeaders([
            'Token' => $token,
            'Language' => ['zh', 'en'],
        ])->get('/api/search/plugin?appid[]=crm&provider[]=default&key[]=test&cursor[]=c1&take[]=5');
        $resp->assertStatus(200)
            ->assertJsonPath('ret', 1)
            ->assertJsonPath('data.entries', [])
            ->assertJsonPath('data.isPaginated', false);
    }

    // -------------------------------------------------------------------------
    // BUG-02: Apps::isValidAppId + 路径穿越防护 + 损坏 YAML 防护
    // -------------------------------------------------------------------------

    public function test_is_valid_app_id_rules(): void
    {
        $valid = [
            'appstore',
            'community_kuaifan_crm',
            'system-functions',
            'com.example.app-1_2',
            self::FAKE_APP_ID,
            str_repeat('a', 128),
        ];
        foreach ($valid as $id) {
            $this->assertTrue(Apps::isValidAppId($id), "Expected valid appId: {$id}");
        }

        $invalid = [
            '',
            '.',
            '..',
            'a..b',
            'community_kuaifan_crm/../community_kuaifan_crm',
            'community_kuaifan_crm/.',
            'community_kuaifan_crm/sub',
            'community_kuaifan_crm\\sub',
            "crm\0",
            "crm\n",
            ' crm',
            'crm ',
            'crm?x=1',
            str_repeat('a', 129),
        ];
        foreach ($invalid as $id) {
            $this->assertFalse(Apps::isValidAppId($id), 'Expected invalid appId: ' . var_export($id, true));
        }
    }

    public function test_apps_and_tokens_and_plugin_search_reject_path_traversal_appids(): void
    {
        $this->installFakeApp();
        [$user, $token] = $this->createUserWithToken('apps_traversal');

        // 合法已安装应用正常读取
        $this->assertTrue(Apps::isInstalled(self::FAKE_APP_ID));
        $this->assertNotNull(Apps::installMark(self::FAKE_APP_ID));
        $this->assertIsArray(Apps::packageConfig(self::FAKE_APP_ID));
        $this->assertSame(self::FAKE_SECRET, Apps::appSecret(self::FAKE_APP_ID));

        // 路径穿越载荷即使指向真实已安装目录也必须彻底拒绝
        $traversalPayloads = [
            self::FAKE_APP_ID . '/../' . self::FAKE_APP_ID,
            self::FAKE_APP_ID . '/.',
            '../config/' . self::FAKE_APP_ID,
        ];

        foreach ($traversalPayloads as $badId) {
            $this->assertFalse(Apps::isInstalled($badId), "isInstalled must reject {$badId}");
            $this->assertNull(Apps::installMark($badId), "installMark must reject {$badId}");
            $this->assertNull(Apps::packageConfig($badId), "packageConfig must reject {$badId}");
            $this->assertSame('', Apps::appSecret($badId), "appSecret must reject {$badId}");

            // PluginSearch::search 返回空
            $searchResult = PluginSearch::search($user, $badId, 'default', 'hello', 10);
            $this->assertSame(['entries' => [], 'isPaginated' => false, 'cursor' => null], $searchResult);

            // AppToken::create 抛出业务异常，不签发 dta_ 令牌
            try {
                AppToken::create((int)$user->userid, $badId, $token);
                $this->fail("AppToken::create must reject {$badId}");
            } catch (ApiException $e) {
                $this->assertNotEmpty($e->getMessage());
            }

            // AppToken::issueService 抛出业务异常，不签发 dts_ 令牌
            try {
                AppToken::issueService($badId, self::FAKE_SECRET);
                $this->fail("AppToken::issueService must reject {$badId}");
            } catch (ApiException $e) {
                $this->assertNotEmpty($e->getMessage());
            }

            // HTTP api/apps/token 拒绝且不返回 dta_ 令牌
            $tokenResp = $this->withHeaders(['Token' => $token])
                ->get('/api/apps/token?appid=' . urlencode($badId));
            $tokenResp->assertStatus(200)
                ->assertJsonPath('ret', 0);
            $this->assertNull($tokenResp->json('data.token'));

            // HTTP api/search/plugin 返回空结果
            $searchResp = $this->withHeaders(['Token' => $token])
                ->get('/api/search/plugin?appid=' . urlencode($badId) . '&key=hello');
            $searchResp->assertStatus(200)
                ->assertJsonPath('ret', 1)
                ->assertJsonPath('data.entries', []);
        }
    }

    public function test_corrupted_yaml_does_not_throw_500(): void
    {
        $cfgDir = base_path('docker/appstore/config/' . self::BROKEN_APP_ID);
        $pkgDir = base_path('docker/appstore/apps/' . self::BROKEN_APP_ID . '/1.0.0');
        @mkdir($cfgDir, 0775, true);
        @mkdir($pkgDir, 0775, true);

        file_put_contents($cfgDir . '/config.yml', "status: installed\n\t: [invalid: yaml: {{");
        file_put_contents($pkgDir . '/config.yml', "name: [broken");
        RequestContext::clean();

        $this->assertFalse(Apps::isInstalled(self::BROKEN_APP_ID));
        $this->assertNull(Apps::installMark(self::BROKEN_APP_ID));
        $this->assertNull(Apps::packageConfig(self::BROKEN_APP_ID));
        $this->assertSame('', Apps::appSecret(self::BROKEN_APP_ID));
    }

    // -------------------------------------------------------------------------
    // BUG-03: UserAppSort::normalizeSorts 载荷上限防护
    // -------------------------------------------------------------------------

    public function test_user_app_sort_normalize_enforces_limits_and_preserves_valid_keys(): void
    {
        $exact128 = str_repeat('k', UserAppSort::MAX_KEY_BYTES);
        $over128 = str_repeat('k', UserAppSort::MAX_KEY_BYTES + 1);
        $over128Utf8 = str_repeat('中', 43); // 129 bytes > 128

        $manyBase = [];
        for ($i = 0; $i < 600; $i++) {
            $manyBase[] = "micro:app_{$i}";
        }

        $normalized = UserAppSort::normalizeSorts([
            'favorites' => [
                '  micro:calendar  ',
                'system:ldap',
                'micro:calendar', // 去重
                '',
                '   ',
                123,
                ['nested'],
                $exact128,
                $over128,
                $over128Utf8,
                'legacy_v1_13/app:key',
            ],
            'base' => $manyBase,
            'admin' => 'not-an-array',
            'unknown_group' => ['should_be_ignored'],
        ]);

        $this->assertSame(['favorites', 'base', 'admin'], array_keys($normalized));
        $this->assertSame([
            'micro:calendar',
            'system:ldap',
            $exact128,
            'legacy_v1_13/app:key',
        ], $normalized['favorites']);
        $this->assertCount(UserAppSort::MAX_ITEMS_PER_GROUP, $normalized['base']);
        $this->assertSame('micro:app_0', $normalized['base'][0]);
        $this->assertSame('micro:app_499', $normalized['base'][499]);
        $this->assertSame([], $normalized['admin']);

        // 非数组入参返回空三分组
        $this->assertSame(
            ['favorites' => [], 'base' => [], 'admin' => []],
            UserAppSort::normalizeSorts('invalid')
        );
    }

    // -------------------------------------------------------------------------
    // BUG-08: Report::generateSign & ReportTemplate 昨日日报与跨年周报
    // -------------------------------------------------------------------------

    public function test_report_generate_sign_does_not_mutate_time_and_fixes_daily_and_cross_year_weekly(): void
    {
        [$user] = $this->createUserWithToken('report_sign');
        $uid = (string)$user->userid;

        // 1. 传入 Carbon 不被原地污染
        $originDaily = Carbon::parse('2026-12-31 14:30:00');
        $dailyYesterday = Report::generateSign(Report::DAILY, -1, $originDaily, $user);
        $this->assertSame('2026-12-31 14:30:00', $originDaily->toDateTimeString());
        $this->assertSame($uid . '20261230', $dailyYesterday);

        $dailyToday = Report::generateSign(Report::DAILY, 0, $originDaily, $user);
        $this->assertSame($uid . '20261231', $dailyToday);

        // 2. 跨年周报：2027-01-01（周五）当周周一为 2026-12-28（2026 年第 53 周）
        Carbon::setTestNow(Carbon::parse('2027-01-01 10:00:00'));
        $originCrossYear = Carbon::parse('2027-01-01 10:00:00');
        $thisWeekSign = Report::generateSign(Report::WEEKLY, 0, $originCrossYear, $user);
        $this->assertSame('2027-01-01 10:00:00', $originCrossYear->toDateTimeString());
        $this->assertSame($uid . '202653', $thisWeekSign);

        $lastWeekSign = Report::generateSign(Report::WEEKLY, -1, $originCrossYear, $user);
        $this->assertSame('2027-01-01 10:00:00', $originCrossYear->toDateTimeString());
        $this->assertSame($uid . '202652', $lastWeekSign);

        // 3. 2027-01-04（周一，2027 年第 1 周）：本周 20271（兼容存量不补零格式），上周 202653
        Carbon::setTestNow(Carbon::parse('2027-01-04 10:00:00'));
        $this->assertSame($uid . '20271', Report::generateSign(Report::WEEKLY, 0, null, $user));
        $this->assertSame($uid . '202653', Report::generateSign(Report::WEEKLY, -1, null, $user));

        // 4. 校验 ReportTemplate::build 的每日 offset=-1 与本周/上周跨年模板 sign 与 generateSign 一致
        Carbon::setTestNow(Carbon::parse('2027-01-01 10:00:00'));
        $tplDailyYesterday = ReportTemplate::build($user, Report::DAILY, -1);
        $this->assertSame($uid . '20261231', $tplDailyYesterday['sign']);
        $this->assertSame(Report::generateSign(Report::DAILY, -1, null, $user), $tplDailyYesterday['sign']);

        $tplThisWeek = ReportTemplate::build($user, Report::WEEKLY, 0);
        $this->assertSame($uid . '202653', $tplThisWeek['sign']);
        $this->assertSame(Report::generateSign(Report::WEEKLY, 0, null, $user), $tplThisWeek['sign']);

        $tplLastWeek = ReportTemplate::build($user, Report::WEEKLY, -1);
        $this->assertSame($uid . '202652', $tplLastWeek['sign']);
        $this->assertSame(Report::generateSign(Report::WEEKLY, -1, null, $user), $tplLastWeek['sign']);

        // 5. 传入显式 $date 给 ReportTemplate::build 时也保持一致
        $explicitDate = Carbon::parse('2026-06-15 09:00:00');
        $tplExplicit = ReportTemplate::build($user, Report::DAILY, -1, $explicitDate);
        $this->assertSame($uid . '20260614', $tplExplicit['sign']);
    }

    // -------------------------------------------------------------------------
    // OBS-01: Badge 清除内置 appstore 角标不报错不刷日志
    // -------------------------------------------------------------------------

    public function test_badge_clear_builtin_appstore_succeeds_silently_without_error_log(): void
    {
        $this->installFakeApp();
        [$user, $token] = $this->createUserWithToken('badge_obs01');

        $errorLogs = [];
        Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$errorLogs): void {
            if (in_array(strtolower($event->level), ['error', 'critical', 'alert', 'emergency'], true)) {
                $errorLogs[] = $event->message;
            }
        });

        // 1. 直接调用 Badge::clearForUser('appstore', 'store') 静默成功
        $res = Badge::clearForUser((int)$user->userid, 'appstore', 'store');
        $this->assertSame(['appid' => 'appstore', 'menu_key' => 'store'], $res);

        // 2. 通过 HTTP 接口调用 api/apps/badge/clear 静默成功且无 ERROR 日志
        $httpResp = $this->withHeaders(['Token' => $token])
            ->post('/api/apps/badge/clear', [
                'appid' => 'appstore',
                'menu_key' => 'store',
            ]);
        $httpResp->assertStatus(200)
            ->assertJsonPath('ret', 1)
            ->assertJsonPath('data.appid', 'appstore')
            ->assertJsonPath('data.menu_key', 'store');
        $this->assertSame([], $errorLogs, 'Clearing builtin appstore badge must not emit ERROR logs');

        // 3. 真正未安装的插件仍保留原有异常语义
        try {
            Badge::clearForUser((int)$user->userid, '__truly_missing_plugin__', 'main');
            $this->fail('Expected ApiException for uninstalled plugin');
        } catch (ApiException $e) {
            $this->assertSame('应用未安装', $e->getMessage());
        }

        // 4. 正常已安装插件清除角标及非法菜单校验不受影响
        AppBadge::upsert([[
            'app_id' => self::FAKE_APP_ID,
            'menu_key' => 'main',
            'userid' => (int)$user->userid,
            'count' => 3,
            'dot' => true,
            'updated_at' => date('Y-m-d H:i:s'),
        ]], ['app_id', 'menu_key', 'userid'], ['count', 'dot', 'updated_at']);

        $cleared = Badge::clearForUser((int)$user->userid, self::FAKE_APP_ID, 'main');
        $this->assertSame(['appid' => self::FAKE_APP_ID, 'menu_key' => 'main'], $cleared);
        $this->assertSame(
            0,
            AppBadge::whereAppId(self::FAKE_APP_ID)->whereMenuKey('main')->whereUserid((int)$user->userid)->count()
        );

        try {
            Badge::clearForUser((int)$user->userid, self::FAKE_APP_ID, 'unknown_menu');
            $this->fail('Expected ApiException for unknown menu_key');
        } catch (ApiException $e) {
            $this->assertSame('菜单不存在', $e->getMessage());
        }

        // 5. 对内置 appstore 调用 Badge::set 仍被密钥校验拒绝
        try {
            Badge::set('appstore', 'any-secret', (int)$user->userid, 'store', 1, false);
            $this->fail('Expected ApiException when setting badge on appstore');
        } catch (ApiException $e) {
            $this->assertSame('密钥无效', $e->getMessage());
        }
    }
}
