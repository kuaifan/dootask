<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Module\AppToken;
use App\Module\Doo;
use App\Services\RequestContext;
use Illuminate\Http\Request;
use Symfony\Component\Yaml\Yaml;
use Tests\TestCase;

class AppServiceTokenTest extends TestCase
{
    private const APP_ID = '__test_service_token_app__';
    private const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

    protected function setUp(): void
    {
        parent::setUp();
        RequestContext::clean();
        $this->installFakeApp(['system/setting/aibot']);
    }

    protected function tearDown(): void
    {
        RequestContext::clean();
        $this->removeDir(base_path('docker/appstore/config/' . self::APP_ID));
        $this->removeDir(base_path('docker/appstore/apps/' . self::APP_ID));
        parent::tearDown();
    }

    private function installFakeApp(array $servicePermissions, int $installNum = 1, array $userPermissions = ['users/lists']): void
    {
        $cfgDir = base_path('docker/appstore/config/' . self::APP_ID);
        $pkgDir = base_path('docker/appstore/apps/' . self::APP_ID . '/1.0.0');
        @mkdir($cfgDir, 0775, true);
        @mkdir($pkgDir, 0775, true);

        file_put_contents($cfgDir . '/config.yml', Yaml::dump([
            'status' => 'installed',
            'install_version' => '1.0.0',
            'install_num' => $installNum,
            'install_at' => '2026-12-03 00:00:00',
            'app_secret' => self::SECRET,
        ], 4, 2));

        file_put_contents($pkgDir . '/config.yml', Yaml::dump([
            'permissions' => $userPermissions,
            'service_permissions' => $servicePermissions,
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

    public function test_issue_and_authorize_service_token_without_user_impersonation(): void
    {
        $issued = AppToken::issueService(self::APP_ID, self::SECRET);
        $this->assertStringStartsWith(AppToken::SERVICE_PREFIX, $issued['token']);
        $this->assertSame(AppToken::TTL, $issued['expires_in']);

        $req = Request::create('/api/system/setting/aibot', 'GET', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer ' . $issued['token'],
        ]);
        $this->assertSame($issued['token'], AppToken::fromRequest($req));

        AppToken::authorize($issued['token'], 'api/system/setting/aibot');

        $this->assertTrue(AppToken::isService());
        $this->assertTrue(AppToken::isService('system/setting/aibot'));
        $this->assertFalse(AppToken::isService('users/lists'));
        $this->assertSame(self::APP_ID, AppToken::serviceAppId());
        $this->assertSame(0, AppToken::current()['userid'] ?? -1);
        $this->assertSame('', AppToken::current()['user_token'] ?? 'x');
        $this->assertSame(0, Doo::userId());
    }

    public function test_issue_rejects_invalid_secret(): void
    {
        $this->expectException(ApiException::class);
        $this->expectExceptionMessage('密钥无效');
        AppToken::issueService(self::APP_ID, 'wrong-secret');
    }

    public function test_issue_rejects_app_without_service_permissions(): void
    {
        $this->installFakeApp([]);
        $this->expectException(ApiException::class);
        $this->expectExceptionMessage('应用未声明后台权限');
        AppToken::issueService(self::APP_ID, self::SECRET);
    }

    public function test_authorize_denies_undeclared_and_user_only_permissions(): void
    {
        $issued = AppToken::issueService(self::APP_ID, self::SECRET);

        // users/lists 只在 permissions 里声明、users/info 是用户默认权限，后台服务令牌一律拒绝
        foreach (['api/users/lists', 'api/users/info', 'api/apps/service_token'] as $path) {
            try {
                AppToken::authorize($issued['token'], $path);
                $this->fail("Expected denial for {$path}");
            } catch (ApiException $e) {
                $this->assertSame(AppToken::RET_DENIED, $e->getCode());
            }
        }
    }

    public function test_authorize_rejects_forbidden_even_if_declared(): void
    {
        $this->installFakeApp(['apps/service_token', 'apps/token', 'users/logout', 'system/setting/aibot']);
        $issued = AppToken::issueService(self::APP_ID, self::SECRET);

        foreach (['api/apps/service_token', 'api/apps/token', 'api/users/logout'] as $path) {
            try {
                AppToken::authorize($issued['token'], $path);
                $this->fail("Expected forbidden denial for {$path}");
            } catch (ApiException $e) {
                $this->assertSame(AppToken::RET_DENIED, $e->getCode());
            }
        }
    }

    public function test_install_mark_change_invalidates_service_token(): void
    {
        $issued = AppToken::issueService(self::APP_ID, self::SECRET);
        // 模拟应用升级/重装，install_num 变化
        $this->installFakeApp(['system/setting/aibot'], 2);

        try {
            AppToken::authorize($issued['token'], 'api/system/setting/aibot');
            $this->fail('Expected invalid token after install_mark change');
        } catch (ApiException $e) {
            $this->assertSame(AppToken::RET_INVALID, $e->getCode());
        }
    }
}
