<?php

namespace Tests\Unit;

use App\Http\Controllers\Api\FileController;
use App\Http\Controllers\IndexController;
use App\Module\Base;
use App\Services\RequestContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Facade;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Tests\TestCase;

class SecurityHardeningTest extends TestCase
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
        parent::tearDown();
    }

    public function test_string2array_decodes_json_and_never_evaluates_php_code(): void
    {
        $this->assertSame(['a' => 1], Base::string2array('{"a":1}'));
        $this->assertSame(['a' => 1], Base::string2array('{\"a\":1}'));
        $this->assertSame(['k' => 'v'], Base::string2array(['k' => 'v']));
        $this->assertSame(['fallback' => true], Base::string2array('', ['fallback' => true]));

        // 不允许再通过 eval 解析 array(...) 字符串
        $marker = sys_get_temp_dir() . '/phpunit_string2array_' . bin2hex(random_bytes(4));
        $payload = 'array(touch(' . var_export($marker, true) . '))';
        $this->assertSame([], Base::string2array($payload));
        $this->assertFileDoesNotExist($marker);
        $this->assertSame([], Base::string2array("array('a' => 1)"));
    }

    public function test_get_ip_ignores_spoofed_client_ip_and_xff_headers(): void
    {
        $runWithServer = function (array $server): string {
            $request = Request::create('/health', 'GET', [], [], [], $server);
            $this->app->instance('request', $request);
            Facade::clearResolvedInstance('request');
            RequestContext::clean();
            return Base::getIp();
        };

        // 经内网 nginx 转发：忽略伪造的 Client-IP / X-Forwarded-For，仅信任 nginx 覆写的 X-Real-IP
        $ip = $runWithServer([
            'REMOTE_ADDR' => '172.18.0.2',
            'HTTP_CLIENT_IP' => '127.0.0.1',
            'HTTP_X_FORWARDED_FOR' => '127.0.0.1, 203.0.113.5',
            'HTTP_X_REAL_IP' => '203.0.113.5',
        ]);
        $this->assertSame('203.0.113.5', $ip);
        $this->assertFalse(Base::is_internal_ip($ip));

        // 直连公网对端：绝不采信外部伪造的 X-Real-IP
        $directExternal = $runWithServer([
            'REMOTE_ADDR' => '198.51.100.9',
            'HTTP_X_REAL_IP' => '127.0.0.1',
            'HTTP_X_FORWARDED_FOR' => '127.0.0.1',
        ]);
        $this->assertSame('198.51.100.9', $directExternal);
        $this->assertFalse(Base::is_internal_ip($directExternal));

        // 容器内直连（如 crontab 请求 127.0.0.1:20000/crontab）
        $local = $runWithServer([
            'REMOTE_ADDR' => '127.0.0.1',
        ]);
        $this->assertSame('127.0.0.1', $local);
        $this->assertTrue(Base::is_internal_ip($local));

        // 容器间经 nginx 转发
        $internalViaNginx = $runWithServer([
            'REMOTE_ADDR' => '172.18.0.2',
            'HTTP_X_REAL_IP' => '172.18.0.5',
        ]);
        $this->assertSame('172.18.0.5', $internalViaNginx);
        $this->assertTrue(Base::is_internal_ip($internalViaNginx));
    }

    public function test_invoke_and_index_controllers_block_non_routable_methods(): void
    {
        // InvokeController 拒绝调用魔术方法与父类继承方法
        foreach (['__before', '__invoke', 'middleware', 'getMiddleware', 'callAction'] as $blocked) {
            $this->get('/api/public/' . $blocked)->assertStatus(404);
        }

        // IndexController::isRoutableMethod 仅允许自身声明的公开端点方法
        $index = new IndexController();
        $ref = new \ReflectionMethod($index, 'isRoutableMethod');
        $ref->setAccessible(true);

        $this->assertTrue($ref->invoke($index, 'health'));
        $this->assertTrue($ref->invoke($index, 'avatar'));
        $this->assertTrue($ref->invoke($index, 'desktop__publish'));

        $this->assertFalse($ref->invoke($index, 'entryAssets'));
        $this->assertFalse($ref->invoke($index, '__invoke'));
        $this->assertFalse($ref->invoke($index, '__before'));
        $this->assertFalse($ref->invoke($index, 'middleware'));
        $this->assertFalse($ref->invoke($index, 'callAction'));
    }

    public function test_avatar_clamps_size_and_handles_invalid_colors(): void
    {
        $uniqueName = 'ZxQ' . random_int(100000, 999999);
        $response = $this->get('/avatar?name=' . $uniqueName . '&size=99999&color=notacolor&background=javascript:alert(1)');
        $response->assertOk();

        $baseResponse = $response->baseResponse;
        $this->assertInstanceOf(BinaryFileResponse::class, $baseResponse);
        $generatedFile = $baseResponse->getFile()->getPathname();
        $this->cleanupFiles[] = $generatedFile;
        $this->assertFileExists($generatedFile);

        $info = getimagesize($generatedFile);
        $this->assertIsArray($info);
        $this->assertSame(512, $info[0]);
        $this->assertSame(512, $info[1]);
    }

    public function test_office_token_rejects_arbitrary_jwt_and_unauthenticated_requests(): void
    {
        // 1. 拒绝任意 JWT claims（非白名单顶层键）
        $this->postJson('/api/file/office/token', [
            'config' => [
                'sub' => 'admin',
                'role' => 'superuser',
                'document' => ['url' => 'http://nginx/api/file/content/?id=1'],
            ],
        ])->assertOk()->assertJsonPath('ret', 0);

        // 2. 拒绝外部或非白名单内网 URL（阻断 SSRF）
        foreach ([
            'http://appstore/internal/secret',
            'http://evil.example.com/api/file/content/?id=1',
            'http://nginx/api/system/setting',
            'http://nginx:8080/api/file/content/?id=1',
            'http://user@nginx/api/file/content/?id=1',
        ] as $badUrl) {
            $this->postJson('/api/file/office/token', [
                'config' => [
                    'document' => ['url' => $badUrl],
                    'editorConfig' => ['mode' => 'view'],
                ],
            ])->assertOk()->assertJsonPath('ret', 0);
        }

        // 3. 拒绝非法 callbackUrl
        $this->postJson('/api/file/office/token', [
            'config' => [
                'document' => ['url' => 'http://nginx/api/file/content/?id=1'],
                'editorConfig' => [
                    'mode' => 'edit',
                    'callbackUrl' => 'http://appstore/hook',
                ],
            ],
        ])->assertOk()->assertJsonPath('ret', 0);

        // 4. 合法 URL 但未登录且非有效分享码：要求登录鉴权（ret != 1）
        $unauth = $this->postJson('/api/file/office/token', [
            'config' => [
                'document' => ['url' => 'http://nginx/api/file/content/?id=1'],
                'editorConfig' => ['mode' => 'view'],
            ],
        ])->assertOk();
        $this->assertNotSame(1, $unauth->json('ret'));

        // 5. 已开启游客访问（guest_access=1）的有效分享链接（FileLink，含 base64 尾部的 '='）以只读模式允许未登录签发合法 JWT
        $guestFile = \App\Models\File::createInstance([
            'pid' => 0,
            'pids' => '',
            'name' => 'demo_' . bin2hex(random_bytes(4)),
            'type' => 'word',
            'ext' => 'docx',
            'userid' => 0,
            'created_id' => 0,
            'guest_access' => 1,
        ]);
        $guestFile->save();
        $shareCode = base64_encode($guestFile->id . ',0,phpunit_' . bin2hex(random_bytes(5)));
        $link = \App\Models\FileLink::createInstance([
            'file_id' => $guestFile->id,
            'code' => $shareCode,
            'userid' => 0,
        ]);
        $link->save();
        try {
            $shareConfig = [
                'document' => [
                    'fileType' => 'docx',
                    'title' => 'demo.docx',
                    'key' => 'docx-1-1700000000',
                    'url' => 'http://nginx/api/file/content/?id=' . $shareCode . '&token=',
                ],
                'editorConfig' => [
                    'mode' => 'view',
                    'lang' => 'zh',
                    'callbackUrl' => null,
                ],
                'events' => [],
            ];
            $guestOk = $this->postJson('/api/file/office/token', [
                'config' => $shareConfig,
            ])->assertOk()->assertJsonPath('ret', 1);
            $jwt = (string) $guestOk->json('data.token');
            $this->assertNotEmpty($jwt);
            $decoded = \Firebase\JWT\JWT::decode($jwt, new \Firebase\JWT\Key(config('app.key'), 'HS256'));
            $this->assertSame($shareConfig['document']['url'], $decoded->document->url);
        } finally {
            $link->forceDelete();
            $guestFile->forceDelete();
        }

        // 6. parseInternalOfficeUrl 放行所有合法内部路径
        $controller = new FileController();
        $ref = new \ReflectionMethod($controller, 'parseInternalOfficeUrl');
        $ref->setAccessible(true);
        $valid = $ref->invoke($controller, 'http://nginx/api/file/content/?id=abc&token=xyz', ['/api/file/content']);
        $this->assertSame(['path' => '/api/file/content', 'query' => 'id=abc&token=xyz'], $valid);
    }
}
