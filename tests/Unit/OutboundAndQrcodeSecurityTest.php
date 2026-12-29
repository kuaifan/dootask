<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Http\Controllers\Api\UsersController;
use App\Models\User;
use App\Models\UserBot;
use App\Models\UserDevice;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\WebSocketDialogUser;
use App\Module\Base;
use App\Module\Doo;
use App\Module\Ihttp;
use App\Module\Interface\DooSo;
use App\Module\WebhookUrlGuard;
use App\Services\RequestContext;
use App\Tasks\BotReceiveMsgTask;
use Carbon\Carbon;
use Illuminate\Cache\ArrayStore;
use Illuminate\Cache\RedisStore;
use Illuminate\Cache\Repository as CacheRepository;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Facade;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Facades\Schema;
use Mockery;
use ReflectionMethod;
use Tests\TestCase;

class OutboundAndQrcodeSecurityTest extends TestCase
{
    /** @var array<int, string> */
    private array $cleanupFiles = [];

    protected function tearDown(): void
    {
        RequestContext::clean();
        foreach ($this->cleanupFiles as $file) {
            if (is_file($file)) {
                @unlink($file);
            }
        }
        $this->cleanupFiles = [];
        parent::tearDown();
    }

    public function test_webhook_guard_rejects_invalid_schemes_credentials_control_chars_and_non_standard_ips(): void
    {
        $publicDns = static fn(string $host): array => ['93.184.216.34'];

        $invalidUrls = [
            '' => 'invalid_url',
            'file:///etc/passwd' => 'invalid_scheme',
            'gopher://127.0.0.1:6379/_INFO' => 'invalid_scheme',
            'dict://redis:6379/info' => 'invalid_scheme',
            'ftp://example.com/hook' => 'invalid_scheme',
            'javascript:alert(1)' => 'invalid_scheme',
            '//example.com/hook' => 'invalid_scheme',
            'http://user:pass@example.com/hook' => 'credentials_not_allowed',
            'https://user@example.com/hook' => 'credentials_not_allowed',
            "https://example.com/hook\r\nX-Injected: 1" => 'control_characters',
            "https://example.com/hook\0" => 'control_characters',
            "https://example.com/hook\t" => 'control_characters',
            'http://example.com\\@127.0.0.1/hook' => 'credentials_not_allowed',
            'http://example.com\\foo/hook' => 'invalid_url',
            'http://2130706433/hook' => 'non_standard_ip',
            'http://0x7f000001/hook' => 'non_standard_ip',
            'http://0x7f.0.0.1/hook' => 'non_standard_ip',
            'http://0177.0.0.1/hook' => 'non_standard_ip',
            'http://127.00.0.1/hook' => 'non_standard_ip',
            'http://127.1/hook' => 'non_standard_ip',
            'http://127.0.1/hook' => 'non_standard_ip',
            'http://0/hook' => 'non_standard_ip',
            'http://2852039166/latest/meta-data' => 'non_standard_ip',
            'http://0xa9fea9fe/latest/meta-data' => 'non_standard_ip',
            'http://169.254.43518/latest/meta-data' => 'non_standard_ip',
            'http://93.184.216.34./hook' => 'non_standard_ip',
        ];

        foreach ($invalidUrls as $url => $expectedReason) {
            $res = WebhookUrlGuard::validate($url, $publicDns, '*');
            $this->assertTrue(Base::isError($res), "Expected URL to be rejected: {$url}");
            $this->assertSame($expectedReason, $res['data']['reason'] ?? null, "Unexpected reason for {$url}");
        }
    }

    public function test_webhook_guard_hard_blocks_loopback_metadata_and_internal_services_even_with_wildcard_allowlist(): void
    {
        config([
            'database.connections.mysql.host' => 'db-primary.corp.local',
            'database.redis.default.host' => '10.99.0.11',
            'dootask.bot_webhook_allow_hosts' => '*',
        ]);

        $hardBlockedUrls = [
            // 环回 / 未指定
            'http://127.0.0.1/hook',
            'http://127.255.255.254:8080/hook',
            'http://[::1]/hook',
            'http://[0:0:0:0:0:0:0:1]/hook',
            'http://localhost/hook',
            'http://LOCALHOST./hook',
            'http://api.localhost/hook',
            'http://0.0.0.0/hook',
            'http://0.1.2.3/hook',
            'http://[::]/hook',
            // 链路本地与云元数据
            'http://169.254.169.254/latest/meta-data/',
            'http://169.254.0.1/hook',
            'http://100.100.100.200/latest/meta-data/',
            'http://[fe80::1]/hook',
            'http://[febf::1]/hook',
            'http://[fd00:ec2::254]/latest/meta-data/',
            // IPv4-mapped IPv6 / NAT64 / 6to4
            'http://[::ffff:127.0.0.1]/hook',
            'http://[::ffff:7f00:1]/hook',
            'http://[::ffff:169.254.169.254]/latest/meta-data/',
            'http://[::ffff:100.100.100.200]/latest/meta-data/',
            'http://[::ffff:0.0.0.1]/hook',
            'http://[64:ff9b::127.0.0.1]/hook',
            'http://[2002:7f00:1::]/hook',
            // DooTask 内部容器服务名
            'http://nginx/api/system/setting',
            'http://php:9000/',
            'http://appstore/internal',
            'http://face:7788/api',
            'http://redis:6379/',
            'http://mysql:3306/',
            'http://mariadb:3306/',
            'http://manticore:9306/',
            'http://elasticsearch:9200/',
            'http://dootask-php/hook',
            'http://dootask-nginx-3bed84/hook',
            'http://dootask-redis-prod.local/hook',
            // config() 中的 DB / Redis 主机名与 IP
            'http://db-primary.corp.local:3306/',
            'http://10.99.0.11:6379/',
        ];

        $publicDns = static fn(string $host): array => ['93.184.216.34'];
        $explicitAllow = '*,localhost,127.0.0.1,169.254.169.254,100.100.100.200,nginx,redis,dootask-php,db-primary.corp.local,10.99.0.11';

        foreach ($hardBlockedUrls as $url) {
            $resWildcard = WebhookUrlGuard::validate($url, $publicDns);
            $this->assertTrue(Base::isError($resWildcard), "Expected hard-block with '*' allowlist: {$url}");

            $resExplicit = WebhookUrlGuard::validate($url, $publicDns, $explicitAllow);
            $this->assertTrue(Base::isError($resExplicit), "Expected hard-block even with explicit allowlist: {$url}");
        }

        // 域名解析到硬性禁止 IP（或混合公网 + 环回/元数据/Redis IP）也必须拦截
        foreach ([
            ['127.0.0.1'],
            ['93.184.216.34', '127.0.0.1'],
            ['169.254.169.254'],
            ['100.100.100.200'],
            ['fd00:ec2::254'],
            ['::ffff:127.0.0.1'],
            ['10.99.0.11'],
        ] as $resolvedIps) {
            $res = WebhookUrlGuard::validate(
                'https://hook.corp.local/notify',
                static fn(string $host): array => $resolvedIps,
                '*'
            );
            $this->assertTrue(Base::isError($res), 'Expected DNS hard-block for IPs: ' . implode(',', $resolvedIps));
            $this->assertSame('blocked_ip', $res['data']['reason'] ?? null);
        }
    }

    public function test_webhook_guard_blocks_private_ranges_by_default_and_respects_allow_hosts(): void
    {
        config([
            'database.connections.mysql.host' => 'mariadb',
            'database.redis.default.host' => 'redis',
            'dootask.bot_webhook_allow_hosts' => '',
        ]);

        // 1. 默认拒绝 RFC1918 / CGNAT / ULA / IPv4-mapped 私网
        $privateIpUrls = [
            'http://10.0.0.5/hook',
            'http://172.16.0.5/hook',
            'http://192.168.1.50/hook',
            'http://100.64.0.10/hook',
            'http://[fd12:3456::1]/hook',
            'http://[fc00::1]/hook',
            'http://[::ffff:10.0.0.5]/hook',
        ];
        foreach ($privateIpUrls as $url) {
            $res = WebhookUrlGuard::validate($url);
            $this->assertTrue(Base::isError($res), "Expected default private IP rejection: {$url}");
            $this->assertSame('private_ip_not_allowed', $res['data']['reason'] ?? null);
            $this->assertStringContainsString('BOT_WEBHOOK_ALLOW_HOSTS', (string) ($res['msg'] ?? ''));
        }

        // 解析到私网 IP 的内网域名默认拒绝并提示配置 BOT_WEBHOOK_ALLOW_HOSTS
        $corpDns = static fn(string $host): array => ['10.20.30.40'];
        $resDefault = WebhookUrlGuard::validate('https://n8n.corp.local/webhook', $corpDns);
        $this->assertTrue(Base::isError($resDefault));
        $this->assertSame('private_ip_not_allowed', $resDefault['data']['reason'] ?? null);
        $this->assertStringContainsString('BOT_WEBHOOK_ALLOW_HOSTS', (string) ($resDefault['msg'] ?? ''));

        // 新增中文提示已登记到 language/original-api.txt
        $originalApiLang = (string) file_get_contents(base_path('language/original-api.txt'));
        $this->assertStringContainsString('目标地址属于内网网段，如需放行请联系管理员配置 BOT_WEBHOOK_ALLOW_HOSTS', $originalApiLang);

        // DNS 解析失败时拒绝
        $emptyDns = static fn(string $host): array => [];
        $resEmptyDns = WebhookUrlGuard::validate('https://unresolvable.example.com/webhook', $emptyDns);
        $this->assertTrue(Base::isError($resEmptyDns));
        $this->assertSame('dns_resolve_failed', $resEmptyDns['data']['reason'] ?? null);

        // 2. 公网目标放行并返回 CURLOPT_RESOLVE 固定列表（防 DNS Rebinding）
        $publicRes = WebhookUrlGuard::validate(
            'https://webhook.example.com/events',
            static fn(string $host): array => ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']
        );
        $this->assertFalse(Base::isError($publicRes));
        $this->assertSame(['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'], $publicRes['data']['ips']);
        $this->assertSame(
            ['webhook.example.com:443:93.184.216.34,[2606:2800:220:1:248:1893:25c8:1946]'],
            $publicRes['data']['resolve']
        );

        // 3. 白名单精确 host/IP 与 *.corp.local 通配子域名放行
        config(['dootask.bot_webhook_allow_hosts' => '192.168.1.50, exact-hook.internal, *.corp.local']);

        $this->assertFalse(Base::isError(WebhookUrlGuard::validate('http://192.168.1.50:8080/hook')));
        $this->assertTrue(Base::isError(WebhookUrlGuard::validate('http://192.168.1.51:8080/hook')));

        $exactRes = WebhookUrlGuard::validate('http://exact-hook.internal:9001/cb', $corpDns);
        $this->assertFalse(Base::isError($exactRes));
        $this->assertSame(['exact-hook.internal:9001:10.20.30.40'], $exactRes['data']['resolve']);

        $wildSubRes = WebhookUrlGuard::validate('https://n8n.corp.local/webhook', $corpDns);
        $this->assertFalse(Base::isError($wildSubRes));
        $this->assertSame(['n8n.corp.local:443:10.20.30.40'], $wildSubRes['data']['resolve']);

        $deepSubRes = WebhookUrlGuard::validate('https://a.b.corp.local/webhook', $corpDns);
        $this->assertFalse(Base::isError($deepSubRes));

        // *.corp.local 不匹配 apex 域名与后缀拼接域名
        $this->assertTrue(Base::isError(WebhookUrlGuard::validate('https://corp.local/webhook', $corpDns)));
        $this->assertTrue(Base::isError(WebhookUrlGuard::validate('https://evilcorp.local/webhook', $corpDns)));

        // 4. 显式 '*' 允许私有网段（RFC1918 / CGNAT / ULA），但环回/元数据等依然硬性禁止
        config(['dootask.bot_webhook_allow_hosts' => '*']);
        foreach ($privateIpUrls as $url) {
            $res = WebhookUrlGuard::validate($url);
            $this->assertFalse(Base::isError($res), "Expected private IP allowed with '*' allowlist: {$url}");
        }
    }

    public function test_webhook_guard_supports_cidr_and_resolved_ip_matching_while_enforcing_hard_blocks(): void
    {
        config([
            'database.connections.mysql.host' => 'mariadb',
            'database.redis.default.host' => '10.99.0.11',
            'dootask.bot_webhook_allow_hosts' => '192.168.1.0/24, 10.0.0.0/8, fd00::/8, 172.16.9.8',
        ]);

        // 1. 直接 IP 命中 IPv4/IPv6 CIDR 放行，未命中 CIDR 拒绝
        $this->assertFalse(Base::isError(WebhookUrlGuard::validate('http://192.168.1.50:8080/hook')));
        $this->assertFalse(Base::isError(WebhookUrlGuard::validate('http://10.20.30.40/hook')));
        $this->assertFalse(Base::isError(WebhookUrlGuard::validate('http://[fd12:3456::1]/hook')));
        $this->assertFalse(Base::isError(WebhookUrlGuard::validate('http://172.16.9.8/hook')));

        $this->assertTrue(Base::isError(WebhookUrlGuard::validate('http://192.168.2.50:8080/hook')));
        $this->assertTrue(Base::isError(WebhookUrlGuard::validate('http://172.16.9.9/hook')));
        $this->assertTrue(Base::isError(WebhookUrlGuard::validate('http://[fc00::1]/hook')));

        // 2. 域名解析出的私网 IP 全部命中精确 IP 或 CIDR 时放行
        $n8nRes = WebhookUrlGuard::validate(
            'https://n8n.corp.local/webhook',
            static fn (string $host): array => ['192.168.1.50']
        );
        $this->assertFalse(Base::isError($n8nRes));
        $this->assertSame(['n8n.corp.local:443:192.168.1.50'], $n8nRes['data']['resolve']);

        $exactIpDomainRes = WebhookUrlGuard::validate(
            'https://exact.corp.local/webhook',
            static fn (string $host): array => ['172.16.9.8']
        );
        $this->assertFalse(Base::isError($exactIpDomainRes));

        $dualStackRes = WebhookUrlGuard::validate(
            'https://dual.corp.local/webhook',
            static fn (string $host): array => ['93.184.216.34', '192.168.1.50', 'fd12:3456::1']
        );
        $this->assertFalse(Base::isError($dualStackRes));

        // 3. 域名解析出多个私网 IP 但存在未命中白名单的 IP -> 拒绝
        $partialPrivateRes = WebhookUrlGuard::validate(
            'https://mixed.corp.local/webhook',
            static fn (string $host): array => ['192.168.1.50', '172.16.0.5']
        );
        $this->assertTrue(Base::isError($partialPrivateRes));
        $this->assertSame('private_ip_not_allowed', $partialPrivateRes['data']['reason'] ?? null);

        // 4. 硬性禁止目标（环回、链路本地、云元数据、AWS IPv6 IMDS、配置中的 Redis IP、内部容器服务名）即使 CIDR 覆盖也绝不放行
        $overbroadCidrs = '127.0.0.0/8,169.254.0.0/16,100.100.100.200/32,fe80::/10,fd00::/8,0.0.0.0/0,::/0,nginx,redis,dootask-php';
        foreach ([
            'http://127.0.0.1/hook',
            'http://[::1]/hook',
            'http://169.254.169.254/latest/meta-data/',
            'http://100.100.100.200/latest/meta-data/',
            'http://[fe80::1]/hook',
            'http://[fd00:ec2::254]/latest/meta-data/',
            'http://10.99.0.11:6379/',
            'http://nginx/hook',
            'http://redis:6379/',
            'http://dootask-php/hook',
        ] as $hardBlockedUrl) {
            $res = WebhookUrlGuard::validate($hardBlockedUrl, static fn (): array => ['192.168.1.50'], $overbroadCidrs);
            $this->assertTrue(Base::isError($res), "Expected hard-blocked target to be rejected despite CIDR allowlist: {$hardBlockedUrl}");
        }

        // 域名解析混入环回/元数据 IP 必须被硬性拦截
        $mixedLoopback = WebhookUrlGuard::validate(
            'https://rebind.corp.local/webhook',
            static fn (): array => ['192.168.1.50', '127.0.0.1'],
            $overbroadCidrs
        );
        $this->assertTrue(Base::isError($mixedLoopback));
        $this->assertSame('blocked_ip', $mixedLoopback['data']['reason'] ?? null);

        // 5. 非法 CIDR 写法不得误匹配为 /0
        $malformedCidrs = '192.168.1.0/abc, 192.168.1.0/, 192.168.1.0/33, 192.168.1.0/-1, 192.168.1.0/24/8, fd00::/129';
        $this->assertTrue(Base::isError(WebhookUrlGuard::validate('http://192.168.1.50/hook', null, $malformedCidrs)));
        $this->assertTrue(Base::isError(WebhookUrlGuard::validate('http://[fd12:3456::1]/hook', null, $malformedCidrs)));
    }

    public function test_bot_edit_allows_editing_legacy_intranet_bot_when_webhook_url_unchanged(): void
    {
        config(['dootask.bot_webhook_allow_hosts' => '']);
        $usingFallbackSqlite = $this->ensureBotCommandTables();
        if (!$usingFallbackSqlite) {
            DB::beginTransaction();
        }

        try {
            $rand = bin2hex(random_bytes(4));
            $owner = User::createInstance([
                'email' => "bot_edit_owner_{$rand}@dootask.test",
                'nickname' => "Owner {$rand}",
                'encrypt' => 'ab12cd',
                'password' => '',
                'bot' => 0,
            ]);
            $owner->save();

            $botUser = User::createInstance([
                'email' => "user-normal-edit-{$rand}@bot.system",
                'nickname' => "Legacy Bot {$rand}",
                'encrypt' => 'ef34gh',
                'password' => '',
                'bot' => 1,
            ]);
            $botUser->save();

            $legacyUrl = 'http://10.0.0.5/legacy-hook';
            $userBot = null;
            UserBot::withoutEvents(static function () use ($owner, $botUser, $legacyUrl, &$userBot): void {
                $userBot = UserBot::createInstance([
                    'userid' => $owner->userid,
                    'bot_id' => $botUser->userid,
                    'clear_day' => 7,
                    'webhook_url' => $legacyUrl,
                    'webhook_events' => [UserBot::WEBHOOK_EVENT_MESSAGE],
                ]);
                $userBot->save();
            });

            $callBotEdit = function (array $payload) use ($owner): array {
                $request = Request::create('/api/users/bot/edit', 'POST', $payload);
                $this->app->instance('request', $request);
                Facade::clearResolvedInstance('request');
                RequestContext::clean();

                $doo = Mockery::mock(DooSo::class);
                $doo->shouldReceive('translate')->andReturnUsing(fn ($value) => (string) $value);
                RequestContext::save('doo_instance', $doo);
                Doo::load(Doo::tokenEncode($owner->userid, (string) $owner->email, (string) $owner->encrypt, 1));
                RequestContext::save('auth', $owner);

                return (new UsersController())->bot__edit();
            };

            // 1. 编辑名称/事件/清理天数，携带未改动的原内网 webhook_url -> 允许保存且原 URL 不变
            $unchangedRes = $callBotEdit([
                'id' => $botUser->userid,
                'name' => 'Renamed Legacy Bot',
                'clear_day' => 30,
                'webhook_url' => ' ' . $legacyUrl . ' ',
                'webhook_events' => [UserBot::WEBHOOK_EVENT_MESSAGE, UserBot::WEBHOOK_EVENT_MEMBER_JOIN],
            ]);
            $this->assertSame(1, $unchangedRes['ret']);
            $this->assertSame('Renamed Legacy Bot', $unchangedRes['data']['name']);
            $this->assertSame(30, $unchangedRes['data']['clear_day']);
            $this->assertSame($legacyUrl, $unchangedRes['data']['webhook_url']);
            $this->assertSame([UserBot::WEBHOOK_EVENT_MESSAGE, UserBot::WEBHOOK_EVENT_MEMBER_JOIN], $unchangedRes['data']['webhook_events']);
            $userBot->refresh();
            $this->assertSame($legacyUrl, $userBot->webhook_url);

            // 2. 修改 webhook_url 为新的未放行内网/环回地址 -> 严格拦截，原值不被篡改
            $changedPrivateRes = $callBotEdit([
                'id' => $botUser->userid,
                'name' => 'Should Not Apply',
                'webhook_url' => 'http://10.0.0.6/new-hook',
            ]);
            $this->assertSame(0, $changedPrivateRes['ret']);
            $this->assertStringContainsString('BOT_WEBHOOK_ALLOW_HOSTS', (string) ($changedPrivateRes['msg'] ?? ''));

            $changedLoopbackRes = $callBotEdit([
                'id' => $botUser->userid,
                'name' => 'Should Not Apply',
                'webhook_url' => 'http://127.0.0.1:6379/ssrf',
            ]);
            $this->assertSame(0, $changedLoopbackRes['ret']);
            $userBot->refresh();
            $this->assertSame($legacyUrl, $userBot->webhook_url);

            // 3. 新建机器人传入未放行内网 webhook_url -> 保持严格拦截
            $createBlockedRes = $callBotEdit([
                'id' => 0,
                'name' => 'New Intranet Bot',
                'webhook_url' => 'http://10.0.0.5/new-bot-hook',
            ]);
            $this->assertSame(0, $createBlockedRes['ret']);
            $this->assertStringContainsString('BOT_WEBHOOK_ALLOW_HOSTS', (string) ($createBlockedRes['msg'] ?? ''));

            // 4. 实际投递 dispatchWebhook 仍严格校验（未配置白名单时不发出请求）
            $this->assertNull($userBot->dispatchWebhook(UserBot::WEBHOOK_EVENT_MESSAGE, ['text' => 'hi']));

            // 5. 清空 webhook_url 为空串 -> 允许清空
            $clearRes = $callBotEdit([
                'id' => $botUser->userid,
                'webhook_url' => '',
            ]);
            $this->assertSame(1, $clearRes['ret']);
            $this->assertSame('', $clearRes['data']['webhook_url']);
            $userBot->refresh();
            $this->assertSame('', $userBot->webhook_url);
        } finally {
            Mockery::close();
            if (!$usingFallbackSqlite) {
                DB::rollBack();
            }
        }
    }

    public function test_user_bot_should_dispatch_and_dispatch_enforce_webhook_guard(): void
    {
        config(['dootask.bot_webhook_allow_hosts' => '']);
        $publicDns = static fn(string $host): array => ['93.184.216.34'];
        $privateDns = static fn(string $host): array => ['10.0.0.8'];

        $blockedBot = new UserBot();
        $blockedBot->webhook_url = 'http://169.254.169.254/latest/meta-data/';
        $blockedBot->webhook_events = [UserBot::WEBHOOK_EVENT_MESSAGE];
        $this->assertFalse($blockedBot->shouldDispatchWebhook(UserBot::WEBHOOK_EVENT_MESSAGE));
        $this->assertNull($blockedBot->dispatchWebhook(UserBot::WEBHOOK_EVENT_MESSAGE, ['text' => 'hi']));

        $privateBot = new UserBot();
        $privateBot->webhook_url = 'https://n8n.corp.local/hook';
        $privateBot->webhook_events = [UserBot::WEBHOOK_EVENT_MESSAGE];
        $this->assertFalse($privateBot->shouldDispatchWebhook(UserBot::WEBHOOK_EVENT_MESSAGE, $privateDns));
        $this->assertNull($privateBot->dispatchWebhook(UserBot::WEBHOOK_EVENT_MESSAGE, ['text' => 'hi'], 5, $privateDns));

        // 白名单放行后允许触发
        config(['dootask.bot_webhook_allow_hosts' => '*.corp.local']);
        $this->assertTrue($privateBot->shouldDispatchWebhook(UserBot::WEBHOOK_EVENT_MESSAGE, $privateDns));

        // 公网地址且命中订阅事件时允许触发
        $publicBot = new UserBot();
        $publicBot->webhook_url = 'https://webhook.example.com/hook';
        $publicBot->webhook_events = [UserBot::WEBHOOK_EVENT_MESSAGE];
        $this->assertTrue($publicBot->shouldDispatchWebhook(UserBot::WEBHOOK_EVENT_MESSAGE, $publicDns));
        $this->assertFalse($publicBot->shouldDispatchWebhook(UserBot::WEBHOOK_EVENT_MEMBER_JOIN, $publicDns));

        // 保存阶段模型级拦截（防绕过控制器直接写入 SSRF URL）
        $unsaved = new UserBot();
        $unsaved->webhook_url = 'http://127.0.0.1:6379/ssrf';
        try {
            $unsaved->save();
            $this->fail('Expected ApiException when saving SSRF webhook_url');
        } catch (ApiException $e) {
            $this->assertNotEmpty($e->getMessage());
        }

        // UserBot::dispatchWebhook() 显式禁止重定向、限制响应体体积（CURLOPT_MAXFILESIZE）并固定 CURLOPT_RESOLVE
        $userBotSource = file_get_contents(base_path('app/Models/UserBot.php'));
        $this->assertIsString($userBotSource);
        $this->assertStringContainsString("'CURLOPT_FOLLOWLOCATION' => false", $userBotSource);
        $this->assertStringContainsString("'CURLOPT_MAXFILESIZE' => self::WEBHOOK_MAX_RESPONSE_BYTES", $userBotSource);
        $this->assertStringContainsString("'CURLOPT_RESOLVE'", $userBotSource);

        // prepareWebhookDispatch + dispatchWebhook 避免重复查两次 DNS
        $dnsCalls = 0;
        $countingDns = static function (string $host) use (&$dnsCalls): array {
            $dnsCalls++;
            return ['93.184.216.34'];
        };
        $prepared = $publicBot->prepareWebhookDispatch(UserBot::WEBHOOK_EVENT_MESSAGE, $countingDns);
        $this->assertNotNull($prepared);
        $this->assertSame(1, $dnsCalls);
        $this->assertSame(['webhook.example.com:443:93.184.216.34'], $prepared['resolve']);

        // BotReceiveMsgTask::handleWebhookRequest 复用 prepareWebhookDispatch 结果传入 dispatchWebhook
        $taskSource = (string) file_get_contents(base_path('app/Tasks/BotReceiveMsgTask.php'));
        $this->assertStringContainsString('prepareWebhookDispatch(', $taskSource);
        $this->assertStringNotContainsString('shouldDispatchWebhook(', $taskSource);
    }

    public function test_bot_receive_msg_task_webhook_command_replies_error_without_throwing(): void
    {
        config(['dootask.bot_webhook_allow_hosts' => '']);
        $usingFallbackSqlite = $this->ensureBotCommandTables();
        $origSystemSetting = Base::setting('system', false, true);
        if (!$usingFallbackSqlite) {
            DB::beginTransaction();
        }

        try {
            $sysSetting = is_array($origSystemSetting) ? $origSystemSetting : [];
            $sysSetting['user_private_chat_mute'] = $sysSetting['user_private_chat_mute'] ?? 'open';
            $sysSetting['user_group_chat_mute'] = $sysSetting['user_group_chat_mute'] ?? 'open';
            Base::setting('system', $sysSetting);

            $rand = bin2hex(random_bytes(4));
            $owner = User::createInstance([
                'email' => "bot_owner_{$rand}@dootask.test",
                'nickname' => "Owner {$rand}",
                'encrypt' => 'ab12cd',
                'password' => '',
                'bot' => 0,
            ]);
            $owner->save();

            $botUser = User::createInstance([
                'email' => "user-normal-{$rand}@bot.system",
                'nickname' => "Bot {$rand}",
                'encrypt' => 'ef34gh',
                'password' => '',
                'bot' => 1,
            ]);
            $botUser->save();

            $userBot = null;
            UserBot::withoutEvents(static function () use ($owner, $botUser, &$userBot): void {
                $userBot = UserBot::createInstance([
                    'userid' => $owner->userid,
                    'bot_id' => $botUser->userid,
                    'webhook_url' => 'https://existing.example.com/hook',
                    'webhook_num' => 3,
                ]);
                $userBot->save();
            });

            $now = Carbon::now();
            $dialogId = WebSocketDialog::insertGetId([
                'type' => 'user',
                'group_type' => '',
                'name' => "bot_cmd_dialog_{$rand}",
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            foreach ([$owner->userid, $botUser->userid] as $uid) {
                WebSocketDialogUser::insert([
                    'dialog_id' => $dialogId,
                    'userid' => $uid,
                    'bot' => $uid === $botUser->userid ? 1 : 0,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            $sendCommand = function (string $cmd) use ($dialogId, $owner, $botUser, $now): ?WebSocketDialogMsg {
                $msgId = WebSocketDialogMsg::insertGetId([
                    'dialog_id' => $dialogId,
                    'dialog_type' => 'user',
                    'userid' => $owner->userid,
                    'type' => 'text',
                    'mtype' => 'text',
                    'msg' => Base::array2json(['text' => $cmd]),
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                $msg = WebSocketDialogMsg::with(['user'])->findOrFail($msgId);
                $task = new BotReceiveMsgTask($botUser->userid, $msgId, []);
                $processMethod = new ReflectionMethod($task, 'processMessage');
                $processMethod->setAccessible(true);
                $processMethod->invoke($task, $msg, $botUser);

                return WebSocketDialogMsg::whereDialogId($dialogId)
                    ->whereUserid($botUser->userid)
                    ->orderByDesc('id')
                    ->first();
            };

            // 1. 内网地址被拒绝：不抛异常中断 Task，且向用户回复明确原因（含 BOT_WEBHOOK_ALLOW_HOSTS）
            $replyPrivate = $sendCommand('/webhook http://10.0.0.5/hook');
            $this->assertNotNull($replyPrivate);
            $this->assertSame('template', $replyPrivate->type);
            $this->assertSame('content', $replyPrivate->msg['type'] ?? null);
            $this->assertStringContainsString('BOT_WEBHOOK_ALLOW_HOSTS', (string) ($replyPrivate->msg['content'] ?? ''));

            // 原 webhook_url 不被污染
            $userBot->refresh();
            $this->assertSame('https://existing.example.com/hook', $userBot->webhook_url);

            // 2. 环回/元数据地址被拒绝：同样回复用户明确提示而不中断 Task
            $replyLoopback = $sendCommand('/webhook http://127.0.0.1:6379/ssrf');
            $this->assertNotNull($replyLoopback);
            $this->assertSame('content', $replyLoopback->msg['type'] ?? null);
            $this->assertNotEmpty($replyLoopback->msg['content'] ?? '');

            $userBot->refresh();
            $this->assertSame('https://existing.example.com/hook', $userBot->webhook_url);
        } finally {
            if (!$usingFallbackSqlite) {
                DB::rollBack();
            }
            Base::setting('system', is_array($origSystemSetting) ? $origSystemSetting : []);
        }
    }

    public function test_env_example_documents_outbound_security_variables(): void
    {
        $envExample = (string) file_get_contents(base_path('.env.example'));
        foreach ([
            'REMOTE_IMAGE_ALLOW_HOSTS',
            'BOT_WEBHOOK_ALLOW_HOSTS',
            'HTTP_SSL_VERIFY',
            'HTTP_CA_BUNDLE',
        ] as $varName) {
            $this->assertMatchesRegularExpression('/^' . preg_quote($varName, '/') . '=/m', $envExample, "Missing {$varName} in .env.example");
        }
    }

    public function test_ihttp_enables_tls_verification_by_default_and_removes_tlsv1_pinning(): void
    {
        // 1. 源码确认已移除不安全的 CURL_SSLVERSION_TLSv1 / CURLOPT_SSLVERSION 强制降级
        $source = file_get_contents(base_path('app/Module/Ihttp.php'));
        $this->assertIsString($source);
        $this->assertStringNotContainsString('CURL_SSLVERSION_TLSv1', $source);
        $this->assertStringNotContainsString('CURLOPT_SSLVERSION', $source);

        // 2. 默认开启证书与主机名校验，且不强设 CURLOPT_SSLVERSION
        config([
            'dootask.http_ssl_verify' => true,
            'dootask.http_ca_bundle' => '',
        ]);
        $defaultBuilt = Ihttp::buildCurlOptions();
        $this->assertSame(true, $defaultBuilt['curl_opts'][CURLOPT_SSL_VERIFYPEER]);
        $this->assertSame(2, $defaultBuilt['curl_opts'][CURLOPT_SSL_VERIFYHOST]);
        $this->assertArrayNotHasKey(CURLOPT_SSLVERSION, $defaultBuilt['curl_opts']);
        $this->assertArrayNotHasKey(CURLOPT_CAINFO, $defaultBuilt['curl_opts']);

        // 3. 全局配置 http_ssl_verify = false 时允许回退关闭校验（兼容自签证书内网场景）
        config(['dootask.http_ssl_verify' => false]);
        $disabledBuilt = Ihttp::buildCurlOptions();
        $this->assertSame(false, $disabledBuilt['curl_opts'][CURLOPT_SSL_VERIFYPEER]);
        $this->assertSame(0, $disabledBuilt['curl_opts'][CURLOPT_SSL_VERIFYHOST]);

        // 4. 调用方可通过 $extra 逐调用覆写（如 DooPushClient 强制开启校验 + Webhook 禁重定向、限体积与固定 IP），未定义 CURLOPT_* 键不泄露为 HTTP 头
        $overrideBuilt = Ihttp::buildCurlOptions([
            'CURLOPT_SSL_VERIFYPEER' => true,
            'CURLOPT_SSL_VERIFYHOST' => 2,
            'CURLOPT_FOLLOWLOCATION' => false,
            'CURLOPT_MAXREDIRS' => 0,
            'CURLOPT_MAXFILESIZE' => UserBot::WEBHOOK_MAX_RESPONSE_BYTES,
            'CURLOPT_RESOLVE' => ['webhook.example.com:443:93.184.216.34'],
            'CURLOPT_UNDEFINED_FAKE_OPTION' => 'must-not-become-header',
            'Content-Type' => 'application/x-www-form-urlencoded',
        ]);
        $this->assertSame(true, $overrideBuilt['curl_opts'][CURLOPT_SSL_VERIFYPEER]);
        $this->assertSame(2, $overrideBuilt['curl_opts'][CURLOPT_SSL_VERIFYHOST]);
        $this->assertSame(false, $overrideBuilt['curl_opts'][CURLOPT_FOLLOWLOCATION]);
        $this->assertSame(0, $overrideBuilt['curl_opts'][CURLOPT_MAXREDIRS]);
        $this->assertSame(UserBot::WEBHOOK_MAX_RESPONSE_BYTES, $overrideBuilt['curl_opts'][CURLOPT_MAXFILESIZE]);
        $this->assertSame(['webhook.example.com:443:93.184.216.34'], $overrideBuilt['curl_opts'][CURLOPT_RESOLVE]);
        $this->assertSame(['Content-Type: application/x-www-form-urlencoded'], $overrideBuilt['headers']);

        // 5. http_ca_bundle 仅在文件存在且可读时设置 CURLOPT_CAINFO
        $caFile = sys_get_temp_dir() . '/phpunit_ca_bundle_' . bin2hex(random_bytes(4)) . '.pem';
        file_put_contents($caFile, "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n");
        $this->cleanupFiles[] = $caFile;

        config([
            'dootask.http_ssl_verify' => true,
            'dootask.http_ca_bundle' => $caFile,
        ]);
        $caBuilt = Ihttp::buildCurlOptions();
        $this->assertSame($caFile, $caBuilt['curl_opts'][CURLOPT_CAINFO]);

        config(['dootask.http_ca_bundle' => $caFile . '.missing']);
        $missingCaBuilt = Ihttp::buildCurlOptions();
        $this->assertArrayNotHasKey(CURLOPT_CAINFO, $missingCaBuilt['curl_opts']);

        // 6. 验证构建出的全部 cURL 选项可被 libcurl 正常接受
        $ch = curl_init();
        $this->assertNotFalse($ch);
        try {
            foreach ($overrideBuilt['curl_opts'] as $opt => $value) {
                $this->assertTrue(curl_setopt($ch, $opt, $value), "curl_setopt failed for option {$opt}");
            }
        } finally {
            curl_close($ch);
        }
    }

    public function test_login_qrcode_approval_is_consumed_atomically_and_cannot_be_replayed(): void
    {
        $usingFallbackSqlite = $this->ensureQrcodeTestTables();
        $this->ensureRedisLockAvailable();

        $code = bin2hex(random_bytes(20)); // 40 chars (>= 32)
        $cacheKey = 'User::qrcode:' . $code;
        Cache::forget($cacheKey);

        $user = User::createInstance([
            'email' => 'qr-once-' . bin2hex(random_bytes(4)) . '@dootask.test',
            'nickname' => 'QR Test User',
            'encrypt' => 'ab12cd',
            'password' => md5('secret'),
            'bot' => 0,
            'login_num' => 0,
        ]);
        $user->save();

        try {
            // 1. 未扫码确认前轮询返回 No identity，不影响后续扫码确认
            $beforeScan = $this->callLoginQrcode(['type' => 'status', 'code' => $code]);
            $this->assertSame(0, $beforeScan['ret']);
            $this->assertSame('No identity', $beforeScan['msg']);

            // 2. 模拟 App 扫码确认（写入缓存）
            Cache::put($cacheKey, $user->userid, now()->addSeconds(30));
            $this->assertTrue(Cache::has($cacheKey));

            // 3. 首次兑换成功，且缓存立即被原子消费（删除）
            $firstRedeem = $this->callLoginQrcode(['type' => 'status', 'code' => $code]);
            $this->assertSame(1, $firstRedeem['ret']);
            $this->assertSame($user->userid, $firstRedeem['data']->userid ?? null);
            $this->assertNotEmpty($firstRedeem['data']->token ?? '');
            $this->assertFalse(Cache::has($cacheKey), 'QR code approval must be removed after first redemption');

            // 4. 重复使用同一 code 再次兑换必须失败
            $replay = $this->callLoginQrcode(['type' => 'status', 'code' => $code]);
            $this->assertSame(0, $replay['ret']);
            $this->assertSame('No identity', $replay['msg']);
        } finally {
            Cache::forget($cacheKey);
            if (!$usingFallbackSqlite) {
                UserDevice::whereUserid($user->userid)->forceDelete();
                $user->forceDelete();
            }
        }
    }

    public function test_login_qrcode_miss_poll_does_not_forget_on_non_redis_and_uses_atomic_lua_on_redis(): void
    {
        $usingFallbackSqlite = $this->ensureQrcodeTestTables();
        $this->ensureRedisLockAvailable();

        $user = User::createInstance([
            'email' => 'qr-race-' . bin2hex(random_bytes(4)) . '@dootask.test',
            'nickname' => 'QR Race User',
            'encrypt' => 'ab12cd',
            'password' => md5('secret'),
            'bot' => 0,
            'login_num' => 0,
        ]);
        $user->save();

        $origDriver = config('cache.default');

        try {
            // 1. 非 Redis 驱动（spy ArrayStore）：未命中轮询绝不调用 forget()，命中后仅调用一次 forget()
            $spyStore = new class extends ArrayStore {
                public int $forgetCalls = 0;

                public function forget($key)
                {
                    $this->forgetCalls++;
                    return parent::forget($key);
                }
            };
            Cache::extend('qr_spy_array', static fn () => new CacheRepository($spyStore));
            config(['cache.stores.qr_spy_array' => ['driver' => 'qr_spy_array'], 'cache.default' => 'qr_spy_array']);
            Cache::setDefaultDriver('qr_spy_array');

            $code1 = bin2hex(random_bytes(20));
            $key1 = 'User::qrcode:' . $code1;

            // 多次未命中轮询：forgetCalls 始终为 0
            $miss1 = $this->callLoginQrcode(['type' => 'status', 'code' => $code1]);
            $miss2 = $this->callLoginQrcode(['type' => 'status', 'code' => $code1]);
            $this->assertSame(0, $miss1['ret']);
            $this->assertSame(0, $miss2['ret']);
            $this->assertSame(0, $spyStore->forgetCalls, 'Polling miss must never invoke forget()');

            // 扫码确认写入后，首次轮询消费并仅 forget 一次
            Cache::put($key1, $user->userid, now()->addSeconds(30));
            $hit = $this->callLoginQrcode(['type' => 'status', 'code' => $code1]);
            $this->assertSame(1, $hit['ret']);
            $this->assertSame($user->userid, $hit['data']->userid ?? null);
            $this->assertSame(1, $spyStore->forgetCalls);
            $this->assertFalse(Cache::has($key1));

            // 消费后再次轮询：未命中不再调用 forget()
            $afterHit = $this->callLoginQrcode(['type' => 'status', 'code' => $code1]);
            $this->assertSame(0, $afterHit['ret']);
            $this->assertSame(1, $spyStore->forgetCalls);

            // 2. RedisStore 路径：验证使用原子 Lua 脚本（存在才 DEL）、正确拼接 prefix 且兼容序列化值
            $evalHistory = [];
            $fakeRedisKv = [];
            $fakeConn = new class($evalHistory, $fakeRedisKv) {
                /** @var array<int, array{script: string, numKeys: int, key: string}> */
                public array $history;
                /** @var array<string, mixed> */
                public array $kv;

                public function __construct(array &$history, array &$kv)
                {
                    $this->history = &$history;
                    $this->kv = &$kv;
                }

                public function get(string $key): mixed
                {
                    return $this->kv[$key] ?? null;
                }

                public function setex(string $key, int $ttl, mixed $value): bool
                {
                    $this->kv[$key] = $value;
                    return true;
                }

                public function set(string $key, mixed $value): bool
                {
                    $this->kv[$key] = $value;
                    return true;
                }

                public function del(string $key): int
                {
                    if (array_key_exists($key, $this->kv)) {
                        unset($this->kv[$key]);
                        return 1;
                    }
                    return 0;
                }

                public function eval(string $script, int $numKeys, string $key): mixed
                {
                    $this->history[] = ['script' => $script, 'numKeys' => $numKeys, 'key' => $key];
                    if (!array_key_exists($key, $this->kv)) {
                        return false;
                    }
                    $val = $this->kv[$key];
                    unset($this->kv[$key]);
                    return $val;
                }
            };

            $redisFactory = Mockery::mock(\Illuminate\Contracts\Redis\Factory::class);
            $redisFactory->shouldReceive('connection')->with('cache')->andReturn($fakeConn);
            $redisStore = new RedisStore($redisFactory, 'dootask_cache:', 'cache');

            Cache::extend('qr_mock_redis', static fn () => new CacheRepository($redisStore));
            config(['cache.stores.qr_mock_redis' => ['driver' => 'qr_mock_redis'], 'cache.default' => 'qr_mock_redis']);
            Cache::setDefaultDriver('qr_mock_redis');

            $code2 = bin2hex(random_bytes(20));
            $prefixedKey2 = 'dootask_cache:User::qrcode:' . $code2;

            // 未命中轮询
            $redisMiss = $this->callLoginQrcode(['type' => 'status', 'code' => $code2]);
            $this->assertSame(0, $redisMiss['ret']);
            $this->assertCount(1, $evalHistory);
            $this->assertSame(1, $evalHistory[0]['numKeys']);
            $this->assertSame($prefixedKey2, $evalHistory[0]['key']);
            $this->assertStringContainsString("redis.call('GET', KEYS[1])", $evalHistory[0]['script']);
            $this->assertStringContainsString("if v ~= false then redis.call('DEL', KEYS[1])", $evalHistory[0]['script']);

            // 命中（序列化格式 i:<userid>; 也应正确反序列化）且立即原子删除
            $fakeRedisKv[$prefixedKey2] = serialize($user->userid);
            $redisHit = $this->callLoginQrcode(['type' => 'status', 'code' => $code2]);
            $this->assertSame(1, $redisHit['ret']);
            $this->assertSame($user->userid, $redisHit['data']->userid ?? null);
            $this->assertArrayNotHasKey($prefixedKey2, $fakeRedisKv);

            // 命中（纯数字字符串格式，对应 RedisStore::put 整型直存）
            $fakeRedisKv[$prefixedKey2] = (string) $user->userid;
            $redisHitNumeric = $this->callLoginQrcode(['type' => 'status', 'code' => $code2]);
            $this->assertSame(1, $redisHitNumeric['ret']);
            $this->assertSame($user->userid, $redisHitNumeric['data']->userid ?? null);
            $this->assertArrayNotHasKey($prefixedKey2, $fakeRedisKv);

            // 3. 若环境存在真实 Redis，再端到端验证真实 RedisStore（含前缀与 phpredis 序列/编码）
            $realRedisAvailable = false;
            try {
                $realStore = Cache::store('redis')->getStore();
                if ($realStore instanceof RedisStore) {
                    $realStore->connection()->ping();
                    $realRedisAvailable = true;
                }
            } catch (\Throwable) {
                $realRedisAvailable = false;
            }
            if ($realRedisAvailable) {
                config(['cache.default' => 'redis']);
                Cache::setDefaultDriver('redis');

                $code3 = bin2hex(random_bytes(20));
                $key3 = 'User::qrcode:' . $code3;
                Cache::forget($key3);
                try {
                    $realMiss = $this->callLoginQrcode(['type' => 'status', 'code' => $code3]);
                    $this->assertSame(0, $realMiss['ret']);

                    Cache::put($key3, $user->userid, now()->addSeconds(30));
                    $realHit = $this->callLoginQrcode(['type' => 'status', 'code' => $code3]);
                    $this->assertSame(1, $realHit['ret']);
                    $this->assertSame($user->userid, $realHit['data']->userid ?? null);
                    $this->assertFalse(Cache::has($key3));

                    $realReplay = $this->callLoginQrcode(['type' => 'status', 'code' => $code3]);
                    $this->assertSame(0, $realReplay['ret']);
                } finally {
                    Cache::forget($key3);
                }
            }
        } finally {
            Mockery::close();
            config(['cache.default' => $origDriver]);
            Cache::setDefaultDriver((string) $origDriver);
            if (!$usingFallbackSqlite) {
                UserDevice::whereUserid($user->userid)->forceDelete();
                $user->forceDelete();
            }
        }
    }

    /**
     * 调用 UsersController::login__qrcode（避免测试环境外部路由中间件干扰，直接验证控制器原子消费逻辑）
     *
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    private function callLoginQrcode(array $query): array
    {
        $request = Request::create('/api/users/login/qrcode', 'GET', $query, [], [], [
            'REMOTE_ADDR' => '203.0.113.10',
        ]);
        $this->app->instance('request', $request);
        Facade::clearResolvedInstance('request');
        RequestContext::clean();

        $controller = new UsersController();
        return $controller->login__qrcode();
    }

    /**
     * 若当前环境未连接测试库（如离线单测容器），回退到内存 SQLite 建最小表结构以完整执行 login__qrcode 测试
     */
    private function ensureQrcodeTestTables(): bool
    {
        try {
            DB::connection()->getPdo();
            if (Schema::hasTable('users') && Schema::hasTable('user_devices') && Schema::hasTable('settings')) {
                return false;
            }
        } catch (\Throwable) {
            // 回退到内存 SQLite
        }

        config([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
        ]);
        DB::purge('sqlite');

        Schema::create('users', function (Blueprint $table) {
            $table->increments('userid');
            $table->string('email')->nullable();
            $table->string('nickname')->nullable();
            $table->string('encrypt')->nullable();
            $table->string('password')->nullable();
            $table->integer('bot')->default(0);
            $table->integer('login_num')->default(0);
            $table->string('last_ip')->nullable();
            $table->timestamp('last_at')->nullable();
            $table->string('line_ip')->nullable();
            $table->timestamp('line_at')->nullable();
            $table->string('lang')->nullable();
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('user_devices', function (Blueprint $table) {
            $table->increments('id');
            $table->integer('userid')->default(0);
            $table->string('hash')->nullable();
            $table->longText('detail')->nullable();
            $table->timestamp('expired_at')->nullable();
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('settings', function (Blueprint $table) {
            $table->increments('id');
            $table->string('name')->nullable();
            $table->longText('setting')->nullable();
            $table->timestamps();
        });

        Schema::create('user_department_members', function (Blueprint $table) {
            $table->increments('id');
            $table->integer('userid')->default(0);
            $table->integer('department_id')->default(0);
            $table->timestamps();
        });

        Schema::create('task_workers', function (Blueprint $table) {
            $table->increments('id');
            $table->longText('args')->nullable();
            $table->longText('error')->nullable();
            $table->timestamp('start_at')->nullable();
            $table->timestamp('end_at')->nullable();
            $table->timestamps();
            $table->softDeletes();
        });

        return true;
    }

    /**
     * 若离线单测容器未连接测试库，确保 /webhook 指令测试所需表结构就绪
     */
    private function ensureBotCommandTables(): bool
    {
        try {
            DB::connection()->getPdo();
            if (
                Schema::hasTable('users')
                && Schema::hasTable('user_bots')
                && Schema::hasTable('web_socket_dialogs')
                && Schema::hasTable('web_socket_dialog_users')
                && Schema::hasTable('web_socket_dialog_msgs')
            ) {
                return false;
            }
        } catch (\Throwable) {
            // 回退到内存 SQLite
        }

        $this->ensureQrcodeTestTables();

        if (!Schema::hasTable('user_bots')) {
            Schema::create('user_bots', function (Blueprint $table) {
                $table->increments('id');
                $table->integer('userid')->default(0);
                $table->integer('bot_id')->default(0);
                $table->integer('clear_day')->default(0);
                $table->timestamp('clear_at')->nullable();
                $table->string('webhook_url')->nullable();
                $table->integer('webhook_num')->default(0);
                $table->text('webhook_events')->nullable();
                $table->timestamps();
            });
        }
        if (!Schema::hasTable('web_socket_dialogs')) {
            Schema::create('web_socket_dialogs', function (Blueprint $table) {
                $table->increments('id');
                $table->string('type')->nullable();
                $table->string('group_type')->nullable();
                $table->string('name')->nullable();
                $table->integer('session_id')->default(0);
                $table->integer('bot')->default(0);
                $table->integer('mute')->default(0);
                $table->timestamps();
                $table->softDeletes();
            });
        }
        if (!Schema::hasTable('web_socket_dialog_users')) {
            Schema::create('web_socket_dialog_users', function (Blueprint $table) {
                $table->increments('id');
                $table->integer('dialog_id')->default(0);
                $table->integer('userid')->default(0);
                $table->integer('bot')->default(0);
                $table->integer('hide')->default(0);
                $table->integer('silence')->default(0);
                $table->timestamp('top_at')->nullable();
                $table->timestamp('last_at')->nullable();
                $table->integer('mark_unread')->default(0);
                $table->string('color')->nullable();
                $table->timestamps();
                $table->softDeletes();
            });
        }
        if (!Schema::hasTable('web_socket_dialog_msgs')) {
            Schema::create('web_socket_dialog_msgs', function (Blueprint $table) {
                $table->increments('id');
                $table->integer('dialog_id')->default(0);
                $table->string('dialog_type')->nullable();
                $table->integer('session_id')->default(0);
                $table->integer('userid')->default(0);
                $table->string('type')->nullable();
                $table->string('mtype')->nullable();
                $table->longText('msg')->nullable();
                $table->longText('emoji')->nullable();
                $table->longText('key')->nullable();
                $table->integer('read')->default(0);
                $table->integer('send')->default(0);
                $table->integer('tag')->default(0);
                $table->integer('todo')->default(0);
                $table->integer('link')->default(0);
                $table->integer('modify')->default(0);
                $table->integer('bot')->default(0);
                $table->integer('reply_num')->default(0);
                $table->integer('reply_id')->default(0);
                $table->integer('forward_id')->default(0);
                $table->integer('forward_num')->default(0);
                $table->timestamps();
                $table->softDeletes();
            });
        }

        return true;
    }

    /**
     * 若离线单测容器未启动 Redis，则为 Lock::withLock 提供最小 Redis Facade mock
     */
    private function ensureRedisLockAvailable(): void
    {
        try {
            Redis::ping();
        } catch (\Throwable) {
            Redis::shouldReceive('set')->andReturn(true);
            Redis::shouldReceive('eval')->andReturn(1);
        }
    }
}
