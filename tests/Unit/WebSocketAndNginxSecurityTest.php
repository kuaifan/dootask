<?php

namespace Tests\Unit;

use App\Models\User;
use App\Models\UserDevice;
use App\Models\WebSocket;
use App\Module\Base;
use App\Module\Doo;
use App\Services\RequestContext;
use App\Services\WebSocketService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Cache;
use ReflectionMethod;
use Tests\TestCase;

class WebSocketAndNginxSecurityTest extends TestCase
{
    use DatabaseTransactions;

    /** @var array<int, string> */
    private array $cacheKeysToClean = [];

    protected function tearDown(): void
    {
        RequestContext::clean();
        foreach ($this->cacheKeysToClean as $key) {
            Cache::forget($key);
        }
        $this->cacheKeysToClean = [];
        parent::tearDown();
    }

    public function test_nginx_default_conf_blocks_php_and_sensitive_files_without_breaking_allowed_routes(): void
    {
        $confPath = base_path('docker/nginx/default.conf');
        $this->assertFileExists($confPath);
        $conf = (string) file_get_contents($confPath);

        // 1. index 指令不得包含 index.php
        $this->assertMatchesRegularExpression('/^\s*index\s+index\.html\s+index\.htm\s*;/m', $conf);
        $this->assertDoesNotMatchRegularExpression('/^\s*index\b[^;\n]*\bindex\.php\b/m', $conf);

        // 2. 不得出现顶层正则 location 拦截 .php（会抢占 /apps/*、/office/、/ai/ 与 /dav/）
        $this->assertDoesNotMatchRegularExpression('/location\s+~\*?\s+[^\n{]*\\\\\.php/i', $conf);

        // 3. 关键既有路由与配置块保持完整
        $this->assertStringContainsString('location ~ \\.well-known', $conf);
        $this->assertStringContainsString('allow all;', $conf);
        $this->assertStringContainsString('location =/ws', $conf);
        $this->assertStringContainsString('location /appstore/', $conf);
        $this->assertStringContainsString('include /var/www/docker/appstore/config/*/nginx.conf;', $conf);
        $this->assertStringContainsString('if ($uri ~* "^/uploads/.*\\.(jpe?g|png|gif|webp)$")', $conf);

        // 4. 提取 location / 内的 return 404 拦截正则并逐一校验
        $this->assertSame(
            1,
            preg_match('/location\s+\/\s*\{(.*?)try_files\s+\$uri\s+@laravels;/s', $conf, $locationMatch),
            'Could not locate location / block in docker/nginx/default.conf'
        );
        $locationBody = $locationMatch[1];

        preg_match_all('/if\s*\(\s*\$uri\s+~\*\s+"([^"]+)"\s*\)\s*\{\s*return\s+404;\s*\}/s', $locationBody, $ruleMatches);
        $blockPatterns = $ruleMatches[1];
        $this->assertGreaterThanOrEqual(3, count($blockPatterns), 'Expected at least 3 return 404 rules in location /');

        $isBlocked = static function (string $uri) use ($blockPatterns): bool {
            foreach ($blockPatterns as $pattern) {
                if (preg_match('#' . str_replace('#', '\\#', $pattern) . '#i', $uri) === 1) {
                    return true;
                }
            }
            return false;
        };

        // 必须拦截的敏感路径与非白名单的 .php 路径（覆盖根目录及任意子目录隐藏文件）
        $mustBlock = [
            '/index.php',
            '/INDEX.PHP',
            '/sub/test.php',
            '/dav.php',
            '/uploads.php',
            '/online/preview.php',
            '/online/other/test.php',
            '/.htaccess',
            '/.HTACCESS',
            '/.env',
            '/.git/config',
            '/.well-known-fake',
            '/uploads/.env',
            '/js/.git/config',
            '/sub/dir/.htaccess',
            '/assets/.DS_Store',
            '/.well-known/acme-challenge/.env',
            '/web.config',
            '/WEB.CONFIG',
            '/dootask.lock',
            '/hot',
        ];
        foreach ($mustBlock as $uri) {
            $this->assertTrue($isBlocked($uri), "Expected URI to be blocked with 404: {$uri}");
        }

        // 必须放行的正常路径（WebDAV / uploads 附件 / online/preview .php、ACME 校验、图片静态资源、前端与接口路由）
        $mustAllow = [
            '/dav/test.php',
            '/dav/nested/dir/script.php',
            '/dav/project/.DS_Store',
            '/dav/sub/.DS_Store',
            '/uploads/shell.php',
            '/uploads/2026/01/demo.PHP',
            '/online/preview/foo.php',
            '/online/preview/sub/bar.PHP',
            '/online/preview/.gitignore',
            '/online/preview/.editorconfig',
            '/online/preview/sub/.env.example',
            '/.well-known/acme-challenge/abc',
            '/.well-known',
            '/uploads/a.png',
            '/uploads/2026/01/avatar.webp',
            '/',
            '/api/users/info',
            '/robots.txt',
            '/privacy.html',
            '/assets/app.js',
        ];
        foreach ($mustAllow as $uri) {
            $this->assertFalse($isBlocked($uri), "Expected URI to be allowed: {$uri}");
        }

        // 5. 校验 location ^~ /uploads/ 块：封堵隐藏文件、对 .php 附件强制 nosniff + attachment、保留图片 CORS 与 @laravels 回退
        $this->assertSame(
            1,
            preg_match('/location\s+\^~\s+\/uploads\/\s*\{(.*?)try_files\s+\$uri\s+@laravels;\s*\}/s', $conf, $uploadsMatch),
            'Could not locate location ^~ /uploads/ block in docker/nginx/default.conf'
        );
        $uploadsBody = $uploadsMatch[1];

        $this->assertMatchesRegularExpression('/if\s*\(\s*\$uri\s+~\*\s+"\\\\\.php\$"\s*\)\s*\{[^}]*add_header\s+X-Content-Type-Options\s+"nosniff"\s+always;[^}]*add_header\s+Content-Disposition\s+"attachment"\s+always;/s', $uploadsBody);
        $this->assertStringContainsString('if ($uri ~* "^/uploads/.*\\.(jpe?g|png|gif|webp)$")', $uploadsBody);

        preg_match_all('/if\s*\(\s*\$uri\s+~\*\s+"([^"]+)"\s*\)\s*\{\s*return\s+404;\s*\}/s', $uploadsBody, $uploadsBlockMatches);
        $this->assertNotEmpty($uploadsBlockMatches[1], 'Expected hidden file return 404 rule in location ^~ /uploads/');
        $isBlockedInUploads = static function (string $uri) use ($uploadsBlockMatches): bool {
            foreach ($uploadsBlockMatches[1] as $pattern) {
                if (preg_match('#' . str_replace('#', '\\#', $pattern) . '#i', $uri) === 1) {
                    return true;
                }
            }
            return false;
        };
        $this->assertTrue($isBlockedInUploads('/uploads/.env'));
        $this->assertTrue($isBlockedInUploads('/uploads/sub/.htaccess'));
        $this->assertTrue($isBlockedInUploads('/uploads/sub/.php'));
        $this->assertFalse($isBlockedInUploads('/uploads/2026/01/report.php'));
        $this->assertFalse($isBlockedInUploads('/uploads/2026/01/avatar.png'));
    }

    public function test_websocket_authenticate_rejects_revoked_device_token_and_accepts_valid_tokens(): void
    {
        $encrypt = Base::generatePassword(6);
        $email = 'ws_sec_' . bin2hex(random_bytes(5)) . '@example.test';
        $user = User::createInstance([
            'email' => $email,
            'encrypt' => $encrypt,
            'password' => Doo::md5s('TestPass123!', $encrypt),
            'nickname' => 'WS Security Test',
            'az' => 'W',
            'bot' => 0,
        ]);
        $user->save();

        $service = new WebSocketService();
        $authMethod = new ReflectionMethod($service, 'authenticateWebToken');
        $authMethod->setAccessible(true);

        // 1. 正常登录签发设备 token：允许建立 WS 连接
        $deviceToken = User::generateToken($user, true);
        $deviceHash = md5($deviceToken);
        $this->cacheKeysToClean[] = UserDevice::ck($deviceHash);
        $this->assertSame($user->userid, $authMethod->invoke($service, $deviceToken, 'zh'));

        // 2. 缓存失效但设备记录仍有效：回退查库校验并通过
        Cache::forget(UserDevice::ck($deviceHash));
        $this->assertSame($user->userid, $authMethod->invoke($service, $deviceToken, 'zh'));

        // 3. 退出登录（按 token 调用 UserDevice::forget）：同 token 不再允许建立新 WS 连接
        UserDevice::forget($deviceToken);
        $this->assertSame(0, $authMethod->invoke($service, $deviceToken, 'zh'));

        // 4. 远程踢出设备（按设备 ID 调用 UserDevice::forget，模拟 api/users/device/logout）
        $user->refresh();
        $kickedToken = User::generateToken($user, true);
        $kickedHash = md5($kickedToken);
        $this->cacheKeysToClean[] = UserDevice::ck($kickedHash);
        $this->assertSame($user->userid, $authMethod->invoke($service, $kickedToken, 'zh'));
        $deviceRow = UserDevice::whereHash($kickedHash)->firstOrFail();
        UserDevice::forget((int) $deviceRow->id);
        $this->assertSame(0, $authMethod->invoke($service, $kickedToken, 'zh'));

        // 5. 无设备短时 token（generateTokenNoDevice）：在 TTL 内缓存命中，允许通过
        // 注意：User::generateToken() 会 unset($user->encrypt)，需先 refresh 恢复完整模型属性
        $user->refresh();
        $noDeviceCacheKey = 'user_token_no_device_' . $user->userid;
        $this->cacheKeysToClean[] = $noDeviceCacheKey;
        $noDeviceToken = User::generateTokenNoDevice($user, now()->addMinutes(5));
        $this->cacheKeysToClean[] = UserDevice::ck(md5($noDeviceToken));
        $this->assertSame($user->userid, $authMethod->invoke($service, $noDeviceToken, 'zh'));

        // 6. 空 token 与非法 token：拒绝
        $this->assertSame(0, $authMethod->invoke($service, '', 'zh'));
        $this->assertSame(0, $authMethod->invoke($service, 'invalid-token-string', 'zh'));
    }

    public function test_websocket_on_open_accepts_active_token_and_closes_revoked_token(): void
    {
        $encrypt = Base::generatePassword(6);
        $email = 'ws_open_' . bin2hex(random_bytes(5)) . '@example.test';
        $user = User::createInstance([
            'email' => $email,
            'encrypt' => $encrypt,
            'password' => Doo::md5s('TestPass123!', $encrypt),
            'nickname' => 'WS OnOpen Test',
            'az' => 'W',
            'bot' => 0,
        ]);
        $user->save();

        $token = User::generateToken($user, true);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($token));

        $service = new WebSocketService();

        // 1. 有效设备 token：推送 open、登记上线且不关闭连接
        $openServer = $this->createMock(\Swoole\WebSocket\Server::class);
        $openServer->expects($this->once())
            ->method('push')
            ->with(
                41,
                $this->callback(static function (string $payload) use ($user): bool {
                    $decoded = json_decode($payload, true);
                    return is_array($decoded)
                        && ($decoded['type'] ?? null) === 'open'
                        && ($decoded['data']['fd'] ?? null) === 41
                        && ($decoded['data']['ud'] ?? null) === $user->userid;
                })
            );
        $openServer->expects($this->never())->method('close');

        $openReq = new \Swoole\Http\Request();
        $openReq->fd = 41;
        $openReq->get = [
            'action' => 'web',
            'token' => $token,
            'language' => 'zh',
            'platform' => 'web',
        ];
        $service->onOpen($openServer, $openReq);
        $this->assertTrue(WebSocket::whereFd(41)->whereUserid($user->userid)->exists());

        // 2. 设备被吊销后复用原 token 重连：推送 No member 并关闭连接，不登记上线
        UserDevice::forget($token);

        $closedServer = $this->createMock(\Swoole\WebSocket\Server::class);
        $closedServer->expects($this->once())
            ->method('push')
            ->with(
                42,
                $this->callback(static function (string $payload): bool {
                    $decoded = json_decode($payload, true);
                    return is_array($decoded)
                        && ($decoded['type'] ?? null) === 'error'
                        && ($decoded['data']['error'] ?? null) === 'No member';
                })
            );
        $closedServer->expects($this->once())
            ->method('close')
            ->with(42);

        $revokedReq = new \Swoole\Http\Request();
        $revokedReq->fd = 42;
        $revokedReq->get = [
            'action' => 'web',
            'token' => $token,
            'language' => 'zh',
            'platform' => 'web',
        ];
        $service->onOpen($closedServer, $revokedReq);
        $this->assertFalse(WebSocket::whereFd(42)->whereUserid($user->userid)->exists());
    }

    public function test_websocket_authenticate_rejects_disabled_user(): void
    {
        $encrypt = Base::generatePassword(6);
        $email = 'ws_disable_' . bin2hex(random_bytes(5)) . '@example.test';
        $user = User::createInstance([
            'email' => $email,
            'encrypt' => $encrypt,
            'password' => Doo::md5s('TestPass123!', $encrypt),
            'nickname' => 'WS Disabled Test',
            'az' => 'W',
            'bot' => 0,
        ]);
        $user->save();

        $token = User::generateToken($user, true);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($token));

        $service = new WebSocketService();
        $authMethod = new ReflectionMethod($service, 'authenticateWebToken');
        $authMethod->setAccessible(true);

        // 1. 正常在职用户：允许通过校验
        $this->assertSame($user->userid, $authMethod->invoke($service, $token, 'zh'));

        // 2. 仅设置 disable_at（模拟离职停用）：即使旧 dtv2 token 未吊销也必须被拒绝
        $user->refresh();
        $user->disable_at = now();
        $user->save();
        $this->assertSame(0, $authMethod->invoke($service, $token, 'zh'));

        // 3. setdisable 同时写入 identity=disable 与 disable_at：onOpen 拒绝并关闭连接
        $user->identity = Base::arrayImplode(['disable']);
        $user->save();
        $this->assertSame(0, $authMethod->invoke($service, $token, 'zh'));

        $closedServer = $this->createMock(\Swoole\WebSocket\Server::class);
        $closedServer->expects($this->once())
            ->method('push')
            ->with(
                43,
                $this->callback(static function (string $payload): bool {
                    $decoded = json_decode($payload, true);
                    return is_array($decoded)
                        && ($decoded['type'] ?? null) === 'error'
                        && ($decoded['data']['error'] ?? null) === 'No member';
                })
            );
        $closedServer->expects($this->once())
            ->method('close')
            ->with(43);

        $disabledReq = new \Swoole\Http\Request();
        $disabledReq->fd = 43;
        $disabledReq->get = [
            'action' => 'web',
            'token' => $token,
            'language' => 'zh',
            'platform' => 'web',
        ];
        $service->onOpen($closedServer, $disabledReq);
        $this->assertFalse(WebSocket::whereFd(43)->whereUserid($user->userid)->exists());

        // 4. 取消停用（cleardisable）：恢复正常连接校验
        $user->disable_at = null;
        $user->identity = '';
        $user->save();
        $this->assertSame($user->userid, $authMethod->invoke($service, $token, 'zh'));
    }
}
