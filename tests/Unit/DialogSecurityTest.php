<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Http\Controllers\Api\DialogController;
use App\Models\User;
use App\Models\UserBot;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\WebSocketDialogUser;
use App\Module\Base;
use App\Module\MsgTool;
use App\Module\RemoteImageFetcher;
use App\Module\StreamUrlValidator;
use App\Services\RequestContext;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Facade;
use Tests\TestCase;

class DialogSecurityTest extends TestCase
{
    use DatabaseTransactions;

    /** 最小有效 1x1 PNG 二进制（不依赖 ext-gd） */
    private const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    /** @var array<int, string> */
    private array $cleanupDirs = [];

    /** @var array<int, string> */
    private array $cleanupFiles = [];

    protected function setUp(): void
    {
        parent::setUp();
        // 使用内存缓存，避免测试污染外部 Redis
        config()->set('cache.default', 'array');
        Cache::setDefaultDriver('array');
        RequestContext::clean();
    }

    protected function tearDown(): void
    {
        RequestContext::clean();
        foreach ($this->cleanupFiles as $file) {
            if (is_file($file)) {
                @unlink($file);
            }
        }
        foreach ($this->cleanupDirs as $dir) {
            if (is_dir($dir)) {
                Base::deleteDirAndFile($dir);
            }
        }
        parent::tearDown();
    }

    /**
     * 设置当前请求并模拟登录态（通过 RequestContext::save('auth', $user)）
     *
     * @param array<string, mixed> $params
     * @param array<string, mixed> $server
     */
    private function bindRequest(?User $user, string $uri = '/api/dialog/msg/stream', string $method = 'POST', array $params = [], array $server = []): void
    {
        $request = Request::create($uri, $method, $params, [], [], $server);
        $this->app->instance('request', $request);
        Facade::clearResolvedInstance('request');
        RequestContext::clean();
        if ($user !== null) {
            RequestContext::save('auth', $user);
        }
    }

    private function createTestUser(string $prefix, int $bot = 0): User
    {
        $rand = bin2hex(random_bytes(5));
        $user = User::createInstance([
            'email' => "{$prefix}_{$rand}@example.test",
            'nickname' => "{$prefix}_{$rand}",
            'encrypt' => $rand,
            'password' => '',
            'bot' => $bot,
        ]);
        $user->save();
        return $user;
    }

    /**
     * @param int[] $memberIds
     */
    private function createTestDialog(string $type, array $memberIds): WebSocketDialog
    {
        $now = Carbon::now();
        $dialogId = WebSocketDialog::insertGetId([
            'type' => $type,
            'group_type' => '',
            'name' => 'test_dialog_' . bin2hex(random_bytes(3)),
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        foreach ($memberIds as $uid) {
            WebSocketDialogUser::insert([
                'dialog_id' => $dialogId,
                'userid' => $uid,
                'bot' => 0,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
        return WebSocketDialog::findOrFail($dialogId);
    }

    private function createTestTextMsg(int $dialogId, int $userid, string $text): WebSocketDialogMsg
    {
        $now = Carbon::now();
        $msgId = WebSocketDialogMsg::insertGetId([
            'dialog_id' => $dialogId,
            'dialog_type' => 'group',
            'userid' => $userid,
            'type' => 'text',
            'mtype' => 'text',
            'msg' => Base::array2json(['text' => $text]),
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        return WebSocketDialogMsg::findOrFail($msgId);
    }

    // -------------------------------------------------------------------------
    // Issue #316-6: msg__forward() 批量转发越权读取
    // -------------------------------------------------------------------------

    public function test_msg_forward_batch_blocks_cross_dialog_unauthorized_messages(): void
    {
        $attacker = $this->createTestUser('fwd_atk');
        $victim = $this->createTestUser('fwd_vic');

        $allowedDialog = $this->createTestDialog('group', [$attacker->userid]);
        $secretDialog = $this->createTestDialog('group', [$victim->userid]);
        $targetDialog = $this->createTestDialog('group', [$attacker->userid]);

        $msgAllowed = $this->createTestTextMsg($allowedDialog->id, $attacker->userid, '<p>normal</p>');
        $msgSecret = $this->createTestTextMsg($secretDialog->id, $victim->userid, '<p>TOP SECRET</p>');

        $this->bindRequest($attacker, '/api/dialog/msg/forward', 'POST', [
            'msg_ids' => [$msgAllowed->id, $msgSecret->id],
            'dialogids' => [$targetDialog->id],
            'show_source' => 1,
            'leave_message' => '',
        ]);

        $controller = new DialogController();
        try {
            $controller->msg__forward();
            $this->fail('Expected ApiException when batch forwarding a message from an unauthorized dialog');
        } catch (ApiException $e) {
            $this->assertSame('不在成员列表内', $e->getMessage());
        }

        // 任何消息都不应被转发进目标会话
        $this->assertSame(0, WebSocketDialogMsg::whereDialogId($targetDialog->id)->count());
    }

    public function test_msg_forward_batch_allows_authorized_messages(): void
    {
        $user = $this->createTestUser('fwd_ok');
        $sourceDialog = $this->createTestDialog('group', [$user->userid]);
        $targetDialog = $this->createTestDialog('group', [$user->userid]);

        $msg1 = $this->createTestTextMsg($sourceDialog->id, $user->userid, '<p>hello 1</p>');
        $msg2 = $this->createTestTextMsg($sourceDialog->id, $user->userid, '<p>hello 2</p>');

        $this->bindRequest($user, '/api/dialog/msg/forward', 'POST', [
            'msg_ids' => [$msg1->id, $msg2->id],
            'dialogids' => [$targetDialog->id],
            'show_source' => 1,
            'leave_message' => '附言内容',
        ]);

        $controller = new DialogController();
        $res = $controller->msg__forward();
        $this->assertSame(1, $res['ret']);
        $this->assertCount(3, $res['data']['msgs']); // 2条转发 + 1条留言
    }

    // -------------------------------------------------------------------------
    // Issue #316-4: 跨会话消息注入与留言 XSS 净化
    // -------------------------------------------------------------------------

    public function test_send_msg_batch_blocks_unauthorized_dialog_and_supports_userids(): void
    {
        $attacker = $this->createTestUser('batch_atk');
        $victim = $this->createTestUser('batch_vic');
        $peer = $this->createTestUser('batch_peer');

        $allowedDialog = $this->createTestDialog('group', [$attacker->userid]);
        $secretDialog = $this->createTestDialog('group', [$victim->userid]);

        // 1) 目标包含未加入会话时整批拒绝，且已加入会话也不会被提前投递
        $this->bindRequest($attacker);
        try {
            WebSocketDialogMsg::sendMsgBatch($attacker, [], [$allowedDialog->id, $secretDialog->id], '<p>injected</p>');
            $this->fail('Expected ApiException when sendMsgBatch targets an unauthorized dialog');
        } catch (ApiException $e) {
            $this->assertSame('不在成员列表内', $e->getMessage());
        }
        $this->assertSame(0, WebSocketDialogMsg::whereDialogId($allowedDialog->id)->count());
        $this->assertSame(0, WebSocketDialogMsg::whereDialogId($secretDialog->id)->count());

        // 2) 通过 userids 自动创建私聊并正常发送
        $sysSetting = Base::setting('system', false, true);
        $sysSetting['user_private_chat_mute'] = $sysSetting['user_private_chat_mute'] ?? 'open';
        $sysSetting['user_group_chat_mute'] = $sysSetting['user_group_chat_mute'] ?? 'open';
        Base::setting('system', $sysSetting);

        $this->bindRequest($attacker);
        $res = WebSocketDialogMsg::sendMsgBatch($attacker, [$peer->userid], [$allowedDialog->id], '<p>hello peer</p>');
        $this->assertSame(1, $res['ret']);
        $this->assertCount(2, $res['data']['msgs']);
        $this->assertSame(1, WebSocketDialogMsg::whereDialogId($allowedDialog->id)->count());
    }

    public function test_forward_and_merge_forward_block_unauthorized_target_dialog(): void
    {
        $attacker = $this->createTestUser('col_atk');
        $victim = $this->createTestUser('col_vic');

        $sourceDialog = $this->createTestDialog('group', [$attacker->userid]);
        $secretDialog = $this->createTestDialog('group', [$victim->userid]);
        $msg = $this->createTestTextMsg($sourceDialog->id, $attacker->userid, '<p>payload</p>');

        $this->bindRequest($attacker);
        try {
            $msg->forwardMsg([$secretDialog->id], [], $attacker, 1, 'hi');
            $this->fail('Expected ApiException when forwardMsg targets an unauthorized dialog');
        } catch (ApiException $e) {
            $this->assertSame('不在成员列表内', $e->getMessage());
        }
        $this->assertSame(0, WebSocketDialogMsg::whereDialogId($secretDialog->id)->count());

        $this->bindRequest($attacker);
        try {
            WebSocketDialogMsg::mergeForwardMsg([$msg->id], [$secretDialog->id], [], $attacker, 1, 'hi');
            $this->fail('Expected ApiException when mergeForwardMsg targets an unauthorized dialog');
        } catch (ApiException $e) {
            $this->assertSame('不在成员列表内', $e->getMessage());
        }
        $this->assertSame(0, WebSocketDialogMsg::whereDialogId($secretDialog->id)->count());
    }

    public function test_leave_message_xss_is_escaped_across_forward_and_helper(): void
    {
        $payload = "<img src=x onerror=alert(1)>\n</p><script>alert('xss')</script>";
        $formatted = MsgTool::formatLeaveMessage($payload);

        $this->assertSame(
            '<p>&lt;img src=x onerror=alert(1)&gt;</p><p>&lt;/p&gt;&lt;script&gt;alert(&#039;xss&#039;)&lt;/script&gt;</p>',
            $formatted
        );
        $this->assertStringNotContainsString('<img', $formatted);
        $this->assertStringNotContainsString('<script', $formatted);
        $this->assertSame('', MsgTool::formatLeaveMessage('   '));
        $this->assertSame('', MsgTool::formatLeaveMessage(['not', 'string']));

        // 验证 forwardMsg 与 mergeForwardMsg 入库的留言文本已转义
        $user = $this->createTestUser('xss_user');
        $sourceDialog = $this->createTestDialog('group', [$user->userid]);
        $targetDialog = $this->createTestDialog('group', [$user->userid]);
        $msg = $this->createTestTextMsg($sourceDialog->id, $user->userid, '<p>source</p>');

        $this->bindRequest($user);
        $fwdRes = $msg->forwardMsg([$targetDialog->id], [], $user, 1, $payload);
        $this->assertSame(1, $fwdRes['ret']);
        $fwdLeave = $fwdRes['data']['msgs'][1]->msg['text'];
        $this->assertSame($formatted, $fwdLeave);

        $this->bindRequest($user);
        $mergeRes = WebSocketDialogMsg::mergeForwardMsg([$msg->id], [$targetDialog->id], [], $user, 1, $payload);
        $this->assertSame(1, $mergeRes['ret']);
        $mergeLeave = $mergeRes['data']['msgs'][1]->msg['text'];
        $this->assertSame($formatted, $mergeLeave);
    }

    // -------------------------------------------------------------------------
    // Issue #316-5: msg__stream() 鉴权、目标授权与 stream_url 校验
    // -------------------------------------------------------------------------

    public function test_msg_stream_requires_auth_and_dialog_relationship(): void
    {
        $userA = $this->createTestUser('stream_a');
        $stranger = $this->createTestUser('stream_c');
        $bot = $this->createTestUser('stream_bot', 1);

        UserBot::withoutEvents(static function () use ($userA, $bot): void {
            UserBot::createInstance([
                'userid' => $userA->userid,
                'bot_id' => $bot->userid,
                'webhook_url' => 'https://bot-service.example.test/webhook',
            ])->save();
        });

        // 1) 未登录调用必须被拒绝
        $this->bindRequest(null, '/api/dialog/msg/stream', 'POST', [
            'userid' => $userA->userid,
            'stream_url' => '/ai/stream/1',
            'source' => 'ai',
        ]);
        $controller = new DialogController();
        try {
            $controller->msg__stream();
            $this->fail('Expected ApiException for unauthenticated msg__stream');
        } catch (ApiException $e) {
            $this->assertSame(-1, $e->getCode());
        }

        // 2) 已登录用户向无共同会话的陌生人推送流式地址 -> 拒绝
        $this->bindRequest($userA, '/api/dialog/msg/stream', 'POST', [
            'userid' => $stranger->userid,
            'stream_url' => '/ai/stream/1',
            'source' => 'ai',
        ]);
        $denied = $controller->msg__stream();
        $this->assertSame(0, $denied['ret']);

        // 3) 自己推给自己（兼容 AI 插件以用户 AppToken 代理）-> 放行
        $this->bindRequest($userA, '/api/dialog/msg/stream', 'POST', [
            'userid' => $userA->userid,
            'stream_url' => '/stream/123?k=v',
            'source' => 'ai',
        ]);
        $selfOk = $controller->msg__stream();
        $this->assertSame(1, $selfOk['ret']);

        // 4) 机器人向共同会话成员推送其 webhook 同域流式地址 -> 放行
        $this->createTestDialog('user', [$bot->userid, $userA->userid]);
        $this->bindRequest($bot, '/api/dialog/msg/stream', 'POST', [
            'userid' => $userA->userid,
            'stream_url' => 'https://bot-service.example.test/sse/42',
            'source' => 'api',
        ], ['HTTP_HOST' => 'site.example.test']);
        $botOk = $controller->msg__stream();
        $this->assertSame(1, $botOk['ret']);

        // 5) 机器人推送未配置的外链 host -> 拒绝
        $this->bindRequest($bot, '/api/dialog/msg/stream', 'POST', [
            'userid' => $userA->userid,
            'stream_url' => 'https://evil.example.test/sse/42',
            'source' => 'api',
        ], ['HTTP_HOST' => 'site.example.test']);
        $botEvil = $controller->msg__stream();
        $this->assertSame(0, $botEvil['ret']);
    }

    public function test_validate_stream_url_enforces_strict_allowlist(): void
    {
        $normalUser = $this->createTestUser('sv_user', 0);
        $botUser = $this->createTestUser('sv_bot', 1);
        UserBot::withoutEvents(static function () use ($normalUser, $botUser): void {
            UserBot::createInstance([
                'userid' => $normalUser->userid,
                'bot_id' => $botUser->userid,
                'webhook_url' => 'https://hooks.mybot.test/receive',
            ])->save();
        });

        $this->bindRequest($normalUser, '/api/dialog/msg/stream', 'POST', [], [
            'HTTP_HOST' => 'dootask.example.test',
        ]);

        // source=ai 合法用例
        $this->assertSame('/ai/stream/1', StreamUrlValidator::validate('/ai/stream/1', 'ai', $normalUser));
        $this->assertSame('/ai/stream/1?id=9', StreamUrlValidator::validate('/stream/1?id=9', 'ai', $normalUser));

        // source=ai 非法用例
        foreach ([
            '',
            '/ai',
            '/ai/',
            '//evil.test/sse',
            '/ai//evil.test/sse',
            'https://evil.test/sse',
            'http://dootask.example.test/ai/sse',
            '/ai/stream/../secret',
            '/ai/stream/%2e%2e/secret',
            "/ai/stream/1\r\nX-Inject: 1",
            '/ai/stream/with space',
            '/ai\\evil',
            'stream/no-leading-slash',
        ] as $badAiUrl) {
            $this->assertNull(StreamUrlValidator::validate($badAiUrl, 'ai', $normalUser), "Expected AI stream URL rejected: {$badAiUrl}");
        }

        // source=api 合法用例
        $this->assertSame('/api/stream/1', StreamUrlValidator::validate('/api/stream/1', 'api', $normalUser));
        $this->assertSame('https://dootask.example.test/sse/1', StreamUrlValidator::validate('https://dootask.example.test/sse/1', 'api', $botUser));
        $this->assertSame('https://hooks.mybot.test/sse/1', StreamUrlValidator::validate('https://hooks.mybot.test/sse/1', 'api', $botUser));

        // source=api 非法用例（普通用户禁止绝对 URL；机器人禁止非白名单 host 与凭据伪装）
        foreach ([
            ['//evil.test/sse', $normalUser],
            ['javascript:alert(1)', $normalUser],
            ['https://dootask.example.test/sse/1', $normalUser],
            ['https://hooks.mybot.test/sse/1', $normalUser],
            ['/api/../secret', $normalUser],
            ['https://evil.test/sse/1', $botUser],
            ['https://hooks.mybot.test@evil.test/sse/1', $botUser],
            ['ftp://hooks.mybot.test/sse/1', $botUser],
            ['//hooks.mybot.test/sse/1', $botUser],
        ] as [$badUrl, $actor]) {
            $this->assertNull(StreamUrlValidator::validate($badUrl, 'api', $actor), "Expected API stream URL rejected: {$badUrl}");
        }
    }

    // -------------------------------------------------------------------------
    // Issue #312-4: RemoteImageFetcher SSRF/LFI 与 formatMsg 安全处理
    // -------------------------------------------------------------------------

    public function test_remote_image_fetcher_blocks_ssrf_lfi_and_internal_services(): void
    {
        $publicDns = static fn (string $host): array => match ($host) {
            'cdn.public.test' => ['93.184.216.34'],
            'rebind-loopback.test' => ['93.184.216.34', '127.0.0.1'],
            'rebind-meta.test' => ['169.254.169.254'],
            'rebind-ipv6-loop.test' => ['::1'],
            'rebind-ipv6-ll.test' => ['fe80::1'],
            'rebind-mapped.test' => ['::ffff:127.0.0.1'],
            'img.corp.local' => ['10.20.30.40'],
            'sub.intranet.corp' => ['192.168.10.25'],
            'loopback.intranet.corp' => ['127.0.0.1'],
            default => [],
        };

        // 1) 非 HTTP(S) 协议与 LFI 路径全部拒绝
        foreach ([
            '/etc/passwd',
            'file:///etc/passwd',
            'php://filter/convert.base64-encode/resource=/etc/passwd',
            'phar:///tmp/evil.phar/a.png',
            'ftp://cdn.public.test/a.png',
            'gopher://127.0.0.1:6379/_INFO',
            'data:image/png;base64,' . self::TINY_PNG_BASE64,
        ] as $lfiUrl) {
            $this->assertNull(RemoteImageFetcher::validateTargetUrl($lfiUrl, $publicDns), "Expected LFI/scheme blocked: {$lfiUrl}");
        }

        // 2) 环回、云元数据、0.0.0.0、非标准 IP 编码、内部容器服务名全部拒绝
        foreach ([
            'http://127.0.0.1/a.png',
            'http://127.0.0.2:8080/a.png',
            'http://0.0.0.0/a.png',
            'http://localhost/a.png',
            'http://sub.localhost/a.png',
            'http://[::1]/a.png',
            'http://[fe80::1]/a.png',
            'http://[::ffff:127.0.0.1]/a.png',
            'http://169.254.169.254/latest/meta-data/',
            'http://100.100.100.200/latest/meta-data/',
            'http://2130706433/a.png',
            'http://0177.0.0.1/a.png',
            'http://0x7f000001/a.png',
            'http://127.1/a.png',
            'http://nginx/a.png',
            'http://php:20000/a.png',
            'http://appstore/a.png',
            'http://face/a.png',
            'http://redis:6379/a.png',
            'http://mysql:3306/a.png',
            'http://mariadb:3306/a.png',
            'http://manticore/a.png',
            'http://elasticsearch:9200/a.png',
            'http://dootask-appstore-demo/a.png',
            'http://host.docker.internal/a.png',
            'http://metadata.google.internal/a.png',
            'https://rebind-loopback.test/a.png',
            'https://rebind-meta.test/a.png',
            'https://rebind-ipv6-loop.test/a.png',
            'https://rebind-ipv6-ll.test/a.png',
            'https://rebind-mapped.test/a.png',
            'https://user:pass@cdn.public.test/a.png',
        ] as $ssrfUrl) {
            $this->assertNull(RemoteImageFetcher::validateTargetUrl($ssrfUrl, $publicDns), "Expected SSRF blocked: {$ssrfUrl}");
        }

        // 3) RFC1918 私有网段默认拒绝
        config()->set('dootask.remote_image_allow_hosts', []);
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://10.20.30.40/a.png', $publicDns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://172.16.0.5/a.png', $publicDns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://192.168.1.10/a.png', $publicDns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://img.corp.local/a.png', $publicDns));

        // 4) 通过 config('dootask.remote_image_allow_hosts') 显式放行企业内网图床，但硬性危险目标依然禁止
        config()->set('dootask.remote_image_allow_hosts', ['img.corp.local', '*.intranet.corp', '10.20.30.40', 'localhost', 'nginx']);
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://img.corp.local/a.png', $publicDns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://sub.intranet.corp/a.png', $publicDns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://10.20.30.40/a.png', $publicDns));
        // 即使写入白名单，环回/容器服务名/解析到环回的域名仍然硬性拒绝
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://localhost/a.png', $publicDns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://nginx/a.png', $publicDns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://loopback.intranet.corp/a.png', $publicDns));

        // 5) 正常公网图片地址放行并固定解析 IP；带尾点域名同时记录 raw_host 与 host
        $validated = RemoteImageFetcher::validateTargetUrl('https://cdn.public.test/photo.png', $publicDns);
        $this->assertNotNull($validated);
        $this->assertSame('93.184.216.34', $validated['ip']);
        $this->assertSame('cdn.public.test', $validated['raw_host']);
        $this->assertSame('cdn.public.test', $validated['host']);

        $normalOpts = RemoteImageFetcher::buildCurlOptions($validated);
        $this->assertSame(['cdn.public.test:443:93.184.216.34'], $normalOpts[CURLOPT_RESOLVE]);

        // B1: 带尾点域名在 CURLOPT_RESOLVE 同时钉住原值与去尾点值，防 curl 8.x DNS Rebinding 绕过
        $trailingDot = RemoteImageFetcher::validateTargetUrl('https://cdn.public.test./photo.png', $publicDns);
        $this->assertNotNull($trailingDot);
        $this->assertSame('cdn.public.test.', $trailingDot['raw_host']);
        $this->assertSame('cdn.public.test', $trailingDot['host']);
        $trailingOpts = RemoteImageFetcher::buildCurlOptions($trailingDot);
        $this->assertSame(
            ['cdn.public.test.:443:93.184.216.34', 'cdn.public.test:443:93.184.216.34'],
            $trailingOpts[CURLOPT_RESOLVE]
        );
    }

    public function test_remote_image_fetcher_blocks_ipv6_embedded_ipv4_nonstandard_ips_and_supports_wildcard_and_tls_config(): void
    {
        $dns = static fn (string $host): array => match ($host) {
            'cdn.public.test' => ['93.184.216.34'],
            'nat64-loop.test' => ['64:ff9b::127.0.0.1'],
            'sixto4-meta.test' => ['2002:a9fe:a9fe::'],
            'translated-loop.test' => ['::ffff:0:127.0.0.1'],
            'img.corp.local' => ['10.20.30.40'],
            'nat64-priv.corp.local' => ['64:ff9b::10.20.30.40'],
            default => [],
        };

        // S5: IPv6 内嵌 IPv4（NAT64 / 6to4 / IPv4-translated / IPv4-mapped）与严格非标准 IP 拦截
        config()->set('dootask.remote_image_allow_hosts', ['*']);
        foreach ([
            'http://[64:ff9b::127.0.0.1]/a.png',
            'http://[64:ff9b::169.254.169.254]/a.png',
            'http://[2002:7f00:1::]/a.png',
            'http://[2002:a9fe:a9fe::]/a.png',
            'http://[::ffff:0:127.0.0.1]/a.png',
            'http://[::ffff:169.254.169.254]/a.png',
            'http://[fd00:ec2::254]/a.png',
            'https://nat64-loop.test/a.png',
            'https://sixto4-meta.test/a.png',
            'https://translated-loop.test/a.png',
            'http://127.1/a.png',
            'http://127.0.1/a.png',
            'http://2130706433/a.png',
            'http://0177.0.0.1/a.png',
            'http://127.00.0.1/a.png',
            'http://0x7f000001/a.png',
            'http://0x7f.0.0.1/a.png',
            'http://169.254.43518/a.png',
            'http://93.184.216.34./a.png',
        ] as $blockedUrl) {
            $this->assertNull(
                RemoteImageFetcher::validateTargetUrl($blockedUrl, $dns),
                "Expected S5 blocked URL even with '*' allowlist: {$blockedUrl}"
            );
        }

        // 未配置白名单时，NAT64 / 6to4 / IPv4-mapped 内嵌私网 IP 也必须拒绝
        config()->set('dootask.remote_image_allow_hosts', []);
        foreach ([
            'http://[64:ff9b::10.0.0.1]/a.png',
            'http://[2002:0a00:0001::]/a.png',
            'http://[::ffff:10.0.0.5]/a.png',
            'https://nat64-priv.corp.local/a.png',
        ] as $privateEmbeddedUrl) {
            $this->assertNull(
                RemoteImageFetcher::validateTargetUrl($privateEmbeddedUrl, $dns),
                "Expected embedded private IPv4 blocked by default: {$privateEmbeddedUrl}"
            );
        }

        // S6: '*' 通配白名单允许 RFC1918/CGNAT/ULA 私网，但仍硬性拦截环回/元数据/内部容器名
        config()->set('dootask.remote_image_allow_hosts', ['*']);
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://10.20.30.40/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://172.16.0.5/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://192.168.1.10/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://100.64.0.10/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://[fd12:3456::1]/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://img.corp.local/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://127.0.0.1/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://169.254.169.254/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://localhost/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://nginx/a.png', $dns));

        // S6: buildCurlOptions 读取 http_ssl_verify 与 http_ca_bundle 配置
        $target = RemoteImageFetcher::validateTargetUrl('https://cdn.public.test/photo.png', $dns);
        $this->assertNotNull($target);

        config()->set('dootask.http_ssl_verify', true);
        config()->set('dootask.http_ca_bundle', '');
        $defaultOpts = RemoteImageFetcher::buildCurlOptions($target);
        $this->assertSame(true, $defaultOpts[CURLOPT_SSL_VERIFYPEER]);
        $this->assertSame(2, $defaultOpts[CURLOPT_SSL_VERIFYHOST]);
        $this->assertArrayNotHasKey(CURLOPT_CAINFO, $defaultOpts);

        config()->set('dootask.http_ssl_verify', false);
        $insecureOpts = RemoteImageFetcher::buildCurlOptions($target);
        $this->assertSame(false, $insecureOpts[CURLOPT_SSL_VERIFYPEER]);
        $this->assertSame(0, $insecureOpts[CURLOPT_SSL_VERIFYHOST]);

        $caFile = sys_get_temp_dir() . '/phpunit_rif_ca_' . bin2hex(random_bytes(4)) . '.pem';
        file_put_contents($caFile, "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n");
        $this->cleanupFiles[] = $caFile;

        config()->set('dootask.http_ssl_verify', true);
        config()->set('dootask.http_ca_bundle', $caFile);
        $caOpts = RemoteImageFetcher::buildCurlOptions($target);
        $this->assertSame($caFile, $caOpts[CURLOPT_CAINFO]);

        config()->set('dootask.http_ca_bundle', $caFile . '.missing');
        $missingCaOpts = RemoteImageFetcher::buildCurlOptions($target);
        $this->assertArrayNotHasKey(CURLOPT_CAINFO, $missingCaOpts);

        // 验证构建的 cURL 选项可被 libcurl 正常接受
        $ch = curl_init();
        $this->assertNotFalse($ch);
        try {
            $this->assertTrue(curl_setopt_array($ch, $caOpts));
        } finally {
            curl_close($ch);
        }
    }

    public function test_decompression_bomb_rejection_and_format_msg_remote_fetch_limit(): void
    {
        $pngBytes = base64_decode(self::TINY_PNG_BASE64, true);
        $this->assertIsString($pngBytes);

        // S8-1: 防解压炸弹（总像素超过 40,000,000 拒绝；合法尺寸放行）
        $buildPngHeader = static function (int $width, int $height): string {
            $ihdrData = pack('NNCCCCC', $width, $height, 8, 2, 0, 0, 0);
            return "\x89PNG\r\n\x1a\n"
                . pack('N', 13)
                . 'IHDR'
                . $ihdrData
                . pack('N', crc32('IHDR' . $ihdrData));
        };

        $bombPng = $buildPngHeader(10000, 5000); // 50,000,000 > 40,000,000
        $this->assertNull(RemoteImageFetcher::validateImageContent($bombPng));

        $hugeEdgePng = $buildPngHeader(50000000, 1); // 单边 > MAX_PIXELS
        $this->assertNull(RemoteImageFetcher::validateImageContent($hugeEdgePng));

        $safeLargePng = $buildPngHeader(5000, 5000); // 25,000,000 <= 40,000,000
        $safeMeta = RemoteImageFetcher::validateImageContent($safeLargePng);
        $this->assertNotNull($safeMeta);
        $this->assertSame(5000, $safeMeta['width']);
        $this->assertSame(5000, $safeMeta['height']);

        // S8-2: formatMsg 单条消息最多抓取 10 张远程图片；超出后安全外链优雅降级保留原链接，非法协议/路径仍替换为占位图
        $sysSetting = Base::setting('system', false, true);
        $sysSetting['image_save_local'] = 'open';
        Base::setting('system', $sysSetting);

        $dialogId = 999992;
        $chatDir = public_path('uploads/chat/' . date('Ym') . '/' . $dialogId);
        $this->cleanupDirs[] = $chatDir;

        $rand = bin2hex(random_bytes(4));
        $imgs = [];
        for ($i = 1; $i <= 12; $i++) {
            $imgs[] = "<img src=\"https://cdn.example.test/limit_{$rand}_{$i}.png\"/>";
        }
        // 超出上限后的非法协议/路径穿越仍不得保留
        $imgs[] = '<img src="file:///etc/passwd#.png"/>';
        $imgs[] = '<img src="php://filter/resource=/etc/passwd#.png"/>';
        $imgs[] = '<img src="/uploads/../../.env?.png"/>';
        $html = '<p>' . implode('', $imgs) . '</p>';

        $fetchCalls = 0;
        $fakeFetcher = static function (string $url) use (&$fetchCalls, $pngBytes): array {
            $fetchCalls++;
            return [
                'content' => $pngBytes,
                'width' => 1,
                'height' => 1,
                'mime' => 'image/png',
                'extension' => 'png',
            ];
        };

        $formatted = WebSocketDialogMsg::formatMsg($html, $dialogId, $fakeFetcher);
        $this->assertSame(WebSocketDialogMsg::MAX_REMOTE_IMAGE_FETCH_PER_MSG, $fetchCalls);
        $this->assertSame(10, substr_count($formatted, "uploads/chat/" . date('Ym') . "/{$dialogId}/"));
        $this->assertStringContainsString("<img class=\"browse\" src=\"https://cdn.example.test/limit_{$rand}_11.png\" alt=\"\"/>", $formatted);
        $this->assertStringContainsString("<img class=\"browse\" src=\"https://cdn.example.test/limit_{$rand}_12.png\" alt=\"\"/>", $formatted);
        $this->assertSame(3, substr_count($formatted, 'images/other/imgerr.jpg'));
    }

    public function test_remote_image_fetcher_supports_cidr_and_resolved_ip_allowlist_while_enforcing_hard_blocks(): void
    {
        $dns = static fn (string $host): array => match ($host) {
            'img.corp.local' => ['192.168.1.50'],
            'exact.corp.local' => ['10.20.30.40'],
            'ipv6.corp.local' => ['fd12:3456::1'],
            'mixed.corp.local' => ['192.168.1.50', '172.16.0.5'],
            'rebind-loop.corp.local' => ['192.168.1.50', '127.0.0.1'],
            'imds6.corp.local' => ['fd00:ec2::254'],
            default => [],
        };

        config()->set('dootask.remote_image_allow_hosts', ['192.168.1.0/24', '10.20.30.40', 'fd00::/8']);

        // 1. 直接 IP 命中 CIDR / 精确 IP 放行，网段外拒绝
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://192.168.1.50/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://10.20.30.40/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('http://[fd12:3456::1]/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://192.168.2.50/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://172.16.0.5/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://[fc00::1]/a.png', $dns));

        // 2. 域名解析的私网 IP 全部命中 CIDR / 精确 IP 时放行；存在未命中 IP 时拒绝
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('https://img.corp.local/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('https://exact.corp.local/a.png', $dns));
        $this->assertNotNull(RemoteImageFetcher::validateTargetUrl('https://ipv6.corp.local/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('https://mixed.corp.local/a.png', $dns));

        // 3. 环回、链路本地、云元数据（含 fd00:ec2::254）与内部容器名始终硬性禁止
        config()->set('dootask.remote_image_allow_hosts', ['127.0.0.0/8', '169.254.0.0/16', '100.100.100.200/32', 'fe80::/10', 'fd00::/8', '0.0.0.0/0', '::/0', 'nginx', 'localhost']);
        foreach ([
            'http://127.0.0.1/a.png',
            'http://[::1]/a.png',
            'http://169.254.169.254/latest/meta-data/',
            'http://100.100.100.200/latest/meta-data/',
            'http://[fe80::1]/a.png',
            'http://[fd00:ec2::254]/a.png',
            'https://imds6.corp.local/a.png',
            'https://rebind-loop.corp.local/a.png',
            'http://nginx/a.png',
            'http://localhost/a.png',
        ] as $hardBlockedUrl) {
            $this->assertNull(
                RemoteImageFetcher::validateTargetUrl($hardBlockedUrl, $dns),
                "Expected hard-blocked URL rejected despite CIDR allowlist: {$hardBlockedUrl}"
            );
        }

        // 4. 非法 CIDR 写法不得误匹配
        config()->set('dootask.remote_image_allow_hosts', ['192.168.1.0/abc', '192.168.1.0/33', 'fd00::/129']);
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://192.168.1.50/a.png', $dns));
        $this->assertNull(RemoteImageFetcher::validateTargetUrl('http://[fd12:3456::1]/a.png', $dns));
    }

    public function test_remote_image_fetcher_rechecks_redirects_and_validates_image_mime(): void
    {
        $pngBytes = base64_decode(self::TINY_PNG_BASE64, true);
        $this->assertIsString($pngBytes);

        $dns = static fn (string $host): array => match ($host) {
            'public.example.test' => ['93.184.216.34'],
            'cdn2.example.test' => ['93.184.216.35'],
            default => [],
        };

        // 1) 重定向到云元数据 / 内部容器服务 -> 拒绝
        $calledTargets = [];
        $redirectToMeta = RemoteImageFetcher::fetch(
            'https://public.example.test/redirect.png',
            $dns,
            static function (array $target) use (&$calledTargets): array {
                $calledTargets[] = $target['url'];
                return [
                    'status' => 302,
                    'headers' => ['location' => 'http://169.254.169.254/latest/meta-data/'],
                    'body' => '',
                ];
            }
        );
        $this->assertNull($redirectToMeta);
        $this->assertSame(['https://public.example.test/redirect.png'], $calledTargets);

        // 2) 返回非图片 HTML 内容（即使 200 OK）-> 拒绝
        $nonImage = RemoteImageFetcher::fetch(
            'https://public.example.test/fake.png',
            $dns,
            static fn (): array => [
                'status' => 200,
                'headers' => ['content-type' => 'image/png'],
                'body' => '<html><script>alert(1)</script></html>',
            ]
        );
        $this->assertNull($nonImage);

        // 3) 合法公网重定向 + 真实 PNG 内容 -> 放行并返回元数据
        $validResult = RemoteImageFetcher::fetch(
            'https://public.example.test/hop.png',
            $dns,
            static function (array $target) use ($pngBytes): array {
                if ($target['host'] === 'public.example.test') {
                    return [
                        'status' => 302,
                        'headers' => ['Location' => 'https://cdn2.example.test/final.png'],
                        'body' => '',
                    ];
                }
                return [
                    'status' => 200,
                    'headers' => ['content-type' => 'image/png'],
                    'body' => $pngBytes,
                ];
            }
        );
        $this->assertNotNull($validResult);
        $this->assertSame(1, $validResult['width']);
        $this->assertSame(1, $validResult['height']);
        $this->assertSame('image/png', $validResult['mime']);
        $this->assertSame('png', $validResult['extension']);
    }

    public function test_format_msg_blocks_lfi_ssrf_and_preserves_local_uploads_and_close_mode(): void
    {
        $pngBytes = base64_decode(self::TINY_PNG_BASE64, true);
        $this->assertIsString($pngBytes);

        // 准备一张本站已上传的合法测试图片
        $testDir = 'uploads/tmp/phpunit_dialog_sec_' . bin2hex(random_bytes(5));
        mkdir(public_path($testDir), 0775, true);
        $this->cleanupDirs[] = public_path($testDir);
        $localImgRel = $testDir . '/sample.png';
        file_put_contents(public_path($localImgRel), $pngBytes);

        // 1) emosearch 阻断 LFI/SSRF，且绝不在 public/uploads/emosearch 落盘非图片文件
        $lfiSrc = 'file:///etc/passwd';
        $emoMd5 = md5($lfiSrc);
        $emoDir = public_path('uploads/emosearch/' . substr($emoMd5, 0, 2) . '/' . substr($emoMd5, 30) . '/');
        $emoHtml = '<img class="emoticon" data-asset="emosearch" data-name="x" src="' . $lfiSrc . '"/>';
        $formattedEmo = WebSocketDialogMsg::formatMsg($emoHtml, 999991);
        $this->assertStringContainsString('images/other/imgerr.jpg', $formattedEmo);
        $this->assertFileDoesNotExist($emoDir . md5s($lfiSrc));

        // 2) 普通网络图片阻断 LFI、目录穿越、SSRF，且正常保留本站已上传图片与 base64 粘贴图片
        $ssrfHtml = '<p>'
            . '<img src="php://filter/convert.base64-encode/resource=/etc/passwd#.png"/>'
            . '<img src="http://127.0.0.1/internal.png"/>'
            . '<img src="http://appstore/secret.png"/>'
            . '<img src="/uploads/../../.env?.png"/>'
            . '<img src="{{RemoteURL}}../.env?.png"/>'
            . '</p>';
        $formattedSsrf = WebSocketDialogMsg::formatMsg($ssrfHtml, 999991);
        $this->assertSame(5, substr_count($formattedSsrf, 'images/other/imgerr.jpg'));

        // 本站已上传图片正常保留
        $localHtml = '<p><img src="https://example.test/' . $localImgRel . '"/></p>';
        $formattedLocal = WebSocketDialogMsg::formatMsg($localHtml, 999991);
        $this->assertStringContainsString('{{RemoteURL}}' . $localImgRel, $formattedLocal);
        $this->assertStringContainsString('width="1" height="1"', $formattedLocal);

        // base64 合法图片正常保存
        $chatDir = public_path('uploads/chat/' . date('Ym') . '/999991');
        $this->cleanupDirs[] = $chatDir;
        $b64Html = '<p><img src="data:image/png;base64,' . self::TINY_PNG_BASE64 . '"/></p>';
        $formattedB64 = WebSocketDialogMsg::formatMsg($b64Html, 999991);
        $this->assertStringContainsString('{{RemoteURL}}uploads/chat/' . date('Ym') . '/999991/', $formattedB64);
        $this->assertStringContainsString('width="1" height="1"', $formattedB64);

        // 3) image_save_local === 'close' 分支：不探测远程图片、仅探测本地 /uploads/、拒绝非 http(s)/相对路径
        $this->assertTrue(RemoteImageFetcher::isSafeExternalOrRelativeSrc('https://cdn.example.test/a.png'));
        $this->assertTrue(RemoteImageFetcher::isSafeExternalOrRelativeSrc('/images/other/logo.png'));
        $this->assertFalse(RemoteImageFetcher::isSafeExternalOrRelativeSrc('file:///etc/passwd'));
        $this->assertFalse(RemoteImageFetcher::isSafeExternalOrRelativeSrc('php://filter/resource=/etc/passwd'));
        $this->assertFalse(RemoteImageFetcher::isSafeExternalOrRelativeSrc('//evil.test/a.png'));
        $this->assertFalse(RemoteImageFetcher::isSafeExternalOrRelativeSrc('/uploads/../../.env'));
        $this->assertFalse(RemoteImageFetcher::isSafeExternalOrRelativeSrc('javascript:alert(1)'));

        $sysSetting = Base::setting('system', false, true);
        $sysSetting['image_save_local'] = 'close';
        Base::setting('system', $sysSetting);

        $closeHtml = '<p>'
            . '<img src="https://unreachable.invalid/demo.png"/>'
            . '<img src="/' . $localImgRel . '"/>'
            . '<img src="php://filter/resource=/etc/passwd#.png"/>'
            . '<img src="file:///etc/passwd#.png"/>'
            . '<img src="//evil.test/steal.png"/>'
            . '</p>';
        $formattedClose = WebSocketDialogMsg::formatMsg($closeHtml, 999991);
        // 远端图片跳过 getimagesize，输出无 width/height 的原 URL
        $this->assertStringContainsString('<img class="browse" src="https://unreachable.invalid/demo.png" alt=""/>', $formattedClose);
        // 本站 /uploads/ 图片保留真实尺寸探测
        $this->assertStringContainsString('<img class="browse" width="1" height="1" src="{{RemoteURL}}' . $localImgRel . '" alt=""/>', $formattedClose);
        // 3 个非法 src 全部降级为占位图
        $this->assertSame(3, substr_count($formattedClose, 'images/other/imgerr.jpg'));
    }
}
