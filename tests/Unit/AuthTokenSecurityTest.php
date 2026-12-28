<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Http\Middleware\WebApi;
use App\Models\User;
use App\Models\UserDevice;
use App\Module\AccessToken;
use App\Module\AppToken;
use App\Module\AuthToken;
use App\Module\Base;
use App\Module\Doo;
use App\Services\RequestContext;
use App\Services\WebSocketService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Facade;
use ReflectionMethod;
use RuntimeException;
use Tests\TestCase;

class AuthTokenSecurityTest extends TestCase
{
    use DatabaseTransactions;

    private mixed $originalAppKey = null;

    /** @var array<int, string> */
    private array $cacheKeysToClean = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->originalAppKey = config('app.key');
        if (!is_string($this->originalAppKey) || trim($this->originalAppKey) === '') {
            config(['app.key' => 'base64:' . base64_encode(random_bytes(32))]);
        }
        RequestContext::clean();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        config(['app.key' => $this->originalAppKey]);
        RequestContext::clean();
        foreach ($this->cacheKeysToClean as $key) {
            Cache::forget($key);
        }
        $this->cacheKeysToClean = [];
        parent::tearDown();
    }

    private function makeUser(string $prefix, int $bot = 0): User
    {
        $encrypt = Base::generatePassword(6);
        $email = $prefix . '_' . bin2hex(random_bytes(5)) . '@example.test';
        $user = User::createInstance([
            'email' => $email,
            'encrypt' => $encrypt,
            'password' => Doo::md5s('TestPass123!', $encrypt),
            'nickname' => $prefix,
            'az' => 'A',
            'bot' => $bot,
        ]);
        $user->save();
        return $user;
    }

    private function bindRequest(Request $request): void
    {
        $this->app->instance('request', $request);
        Facade::clearResolvedInstance('request');
        RequestContext::clean();
    }

    public function test_same_user_same_second_produces_non_deterministic_url_safe_tokens(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 28, 12, 0, 0));

        $token1 = AuthToken::encode(42, 'alice@example.test', 'enc123', 15);
        $token2 = AuthToken::encode(42, 'alice@example.test', 'enc123', 15);

        $this->assertNotSame($token1, $token2);
        foreach ([$token1, $token2] as $token) {
            $this->assertStringStartsWith(AuthToken::PREFIX, $token);
            $body = substr($token, strlen(AuthToken::PREFIX));
            $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]+$/', $body);
            $this->assertStringNotContainsString('+', $token);
            $this->assertStringNotContainsString('/', $token);
            $this->assertStringNotContainsString('=', $token);
            $this->assertSame($token, urlencode($token));

            $decoded = AuthToken::decode($token);
            $this->assertSame([
                'userid' => 42,
                'email' => 'alice@example.test',
                'encrypt' => 'enc123',
                'expired_at' => '2027-01-12 12:00:00',
            ], $decoded);
        }
    }

    public function test_normal_ttl_and_permanent_bot_token_expiration(): void
    {
        $now = Carbon::create(2026, 12, 28, 12, 0, 0);
        Carbon::setTestNow($now);

        $normalToken = AuthToken::encode(100, 'user@example.test', 'e1', 7);
        $botToken = AuthToken::encode(101, 'bot@example.test', 'e2', 0);
        $negativeDaysToken = AuthToken::encode(102, 'bot2@example.test', 'e3', -5);

        $normal = AuthToken::decode($normalToken);
        $bot = AuthToken::decode($botToken);
        $neg = AuthToken::decode($negativeDaysToken);

        $this->assertNotNull($normal);
        $this->assertSame('2027-01-04 12:00:00', $normal['expired_at']);
        $this->assertFalse(AuthToken::isExpired($normal['expired_at']));

        $this->assertNotNull($bot);
        $this->assertNull($bot['expired_at']);
        $this->assertFalse(AuthToken::isExpired($bot['expired_at']));

        $this->assertNotNull($neg);
        $this->assertNull($neg['expired_at']);
        $this->assertFalse(AuthToken::isExpired($neg['expired_at']));

        // 快进 7 天后 + 1 秒：普通 token 过期，机器人永久 token 仍未过期
        Carbon::setTestNow($now->copy()->addDays(7)->addSecond());
        $this->assertTrue(AuthToken::isExpired($normal['expired_at']));
        $this->assertFalse(AuthToken::isExpired($bot['expired_at']));

        // 快进 10 年：机器人永久 token 仍不过期
        Carbon::setTestNow($now->copy()->addYears(10));
        $this->assertFalse(AuthToken::isExpired($bot['expired_at']));

        // 非法日期字符串默认按过期处理（fail-closed）
        $this->assertTrue(AuthToken::isExpired('not-a-date-string'));
    }

    public function test_decode_rejects_tampered_malformed_and_legacy_3des_tokens(): void
    {
        $valid = AuthToken::encode(77, 'sec@example.test', 'abcdef', 15);
        $body = substr($valid, strlen(AuthToken::PREFIX));
        $padLen = (4 - (strlen($body) % 4)) % 4;
        $raw = base64_decode(strtr($body . str_repeat('=', $padLen), '-_', '+/'), true);
        $this->assertIsString($raw);

        $encodeBody = static fn (string $bytes): string => AuthToken::PREFIX . rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');

        // 1. 篡改 nonce 第 1 字节
        $tamperedNonce = $raw;
        $tamperedNonce[0] = chr(ord($tamperedNonce[0]) ^ 0x01);
        $this->assertNull(AuthToken::decode($encodeBody($tamperedNonce)));

        // 2. 篡改密文中间字节
        $tamperedCipher = $raw;
        $mid = SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES + 5;
        $tamperedCipher[$mid] = chr(ord($tamperedCipher[$mid]) ^ 0x80);
        $this->assertNull(AuthToken::decode($encodeBody($tamperedCipher)));

        // 3. 篡改 Poly1305 认证标签末尾字节
        $tamperedTag = $raw;
        $last = strlen($tamperedTag) - 1;
        $tamperedTag[$last] = chr(ord($tamperedTag[$last]) ^ 0xFF);
        $this->assertNull(AuthToken::decode($encodeBody($tamperedTag)));

        // 4. 截断密文 / 长度不足
        $this->assertNull(AuthToken::decode($encodeBody(substr($raw, 0, 10))));
        $this->assertNull(AuthToken::decode($encodeBody(substr($raw, 0, SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES + SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_ABYTES))));
        $this->assertNull(AuthToken::decode($encodeBody(substr($raw, 0, -1))));

        // 5. 前缀伪造、非法字符、非标准 base64url、老 3DES 格式（16/24/32 字节块）
        $legacy16 = rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '=');
        $legacy24 = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
        $legacy32 = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');

        $invalidInputs = [
            null,
            '',
            false,
            12345,
            ['token' => $valid],
            'dtv1.' . $body,
            'dtv2' . $body,
            'DTV2.' . $body,
            'dtv2.',
            'dtv2.a', // remainder % 4 === 1
            $valid . '=',
            'dtv2.' . str_replace('-', '+', $body) . '+/',
            $valid . ' ',
            "dtv2.{$body}\n",
            $legacy16,
            $legacy24,
            $legacy32,
            'dtv2.' . $legacy16,
            'dtv2.' . $legacy24,
            'dtp_' . bin2hex(random_bytes(16)),
            'dta_' . bin2hex(random_bytes(16)),
        ];

        foreach ($invalidInputs as $input) {
            $this->assertNull(AuthToken::decode($input));
            $this->assertSame([], Doo::tokenDecode($input));
        }

        // 6. 非规范 base64url 尾部比特篡改（若长度非 4 的倍数）
        if (strlen($raw) % 3 !== 0) {
            $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
            $lastChar = $body[strlen($body) - 1];
            $pos = strpos($alphabet, $lastChar);
            $this->assertIsInt($pos);
            // 翻转最低位（未使用 padding 比特），base64_decode 会解出同字节但非规范编码
            $mutatedBody = substr($body, 0, -1) . $alphabet[$pos ^ 1];
            $this->assertNull(AuthToken::decode(AuthToken::PREFIX . $mutatedBody));
        }
    }

    public function test_instance_key_isolation_and_empty_app_key_rejection(): void
    {
        config(['app.key' => 'base64:' . base64_encode(str_repeat('A', 32))]);
        $tokenA = AuthToken::encode(88, 'iso@example.test', 'keyA', 15);
        $this->assertNotNull(AuthToken::decode($tokenA));

        // 更换 config('app.key') 后立即失效（证明不静态缓存 app.key 且实例间密钥隔离）
        config(['app.key' => 'base64:' . base64_encode(str_repeat('B', 32))]);
        $this->assertNull(AuthToken::decode($tokenA));

        // 切回原 key 后可正常解码
        config(['app.key' => 'base64:' . base64_encode(str_repeat('A', 32))]);
        $decoded = AuthToken::decode($tokenA);
        $this->assertNotNull($decoded);
        $this->assertSame(88, $decoded['userid']);

        // app.key 为空时：解码返回 null，签发抛出异常
        config(['app.key' => '']);
        $this->assertNull(AuthToken::decode($tokenA));
        $this->expectException(RuntimeException::class);
        AuthToken::encode(88, 'iso@example.test', 'keyA', 15);
    }

    public function test_doo_load_request_context_semantics_and_lazy_init(): void
    {
        $token1 = Doo::tokenEncode(11, 'u1@example.test', 'enc1', 10);
        $token2 = Doo::tokenEncode(22, 'u2@example.test', 'enc2', 0);

        // 1. 首次 load 加载 token1
        RequestContext::clean();
        Doo::load($token1);
        $this->assertSame(11, Doo::userId());
        $this->assertSame('u1@example.test', Doo::userEmail());
        $this->assertSame('enc1', Doo::userEncrypt());
        $this->assertSame($token1, Doo::userToken());
        $this->assertNotNull(Doo::userExpiredAt());
        $this->assertFalse(Doo::userExpired());

        // 2. 沿用首次加载语义：未 clean 时再次 Doo::load($token2) 保持 token1
        Doo::load($token2);
        $this->assertSame(11, Doo::userId());
        $this->assertSame($token1, Doo::userToken());

        // 3. RequestContext::clean() 后重新 Doo::load($token2) 加载 token2（永久 token）
        RequestContext::clean();
        Doo::load($token2);
        $this->assertSame(22, Doo::userId());
        $this->assertSame('u2@example.test', Doo::userEmail());
        $this->assertSame('enc2', Doo::userEncrypt());
        $this->assertSame($token2, Doo::userToken());
        $this->assertNull(Doo::userExpiredAt());
        $this->assertFalse(Doo::userExpired());

        // 4. 未显式调用 Doo::load() 时，自动从 request() 的 Base::token() 初始化（含 query dootask-token）
        $req = Request::create('/api/file/content/office', 'GET', ['dootask-token' => $token1]);
        $this->bindRequest($req);
        $this->assertSame(11, Doo::userId());
        $this->assertSame($token1, Doo::userToken());

        // 5. 非法 token 视作未登录
        RequestContext::clean();
        Doo::load('legacy-or-invalid-token');
        $this->assertSame(0, Doo::userId());
        $this->assertSame('', Doo::userEmail());
        $this->assertSame('', Doo::userEncrypt());
        $this->assertSame('', Doo::userToken());
        $this->assertNull(Doo::userExpiredAt());
        $this->assertFalse(Doo::userExpired());
    }

    public function test_user_auth_device_bot_and_password_change_flow(): void
    {
        $now = Carbon::create(2026, 12, 28, 12, 0, 0);
        Carbon::setTestNow($now);

        // 1. 普通用户：generateToken -> UserDevice::record/check -> User::auth()
        $user = $this->makeUser('auth_normal', 0);
        $token = User::generateToken($user, true);
        $this->assertStringStartsWith(AuthToken::PREFIX, $token);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($token));

        $device = UserDevice::whereHash(md5($token))->first();
        $this->assertNotNull($device);
        $this->assertSame($user->userid, (int) $device->userid);
        $this->assertNotNull($device->expired_at);

        $this->bindRequest(Request::create('/api/users/info', 'GET', [], [], [], ['HTTP_TOKEN' => $token]));
        Doo::load();
        $authed = User::auth();
        $this->assertSame($user->userid, $authed->userid);
        $this->assertSame(1, $device->is_current);

        // 2. 改密（encrypt 变更）后旧 token 立即无法通过 User::auth()
        $user->refresh();
        $user->encrypt = Base::generatePassword(6);
        $user->save();
        RequestContext::clean();
        Doo::load($token);
        try {
            User::auth();
            $this->fail('Expected ApiException after encrypt change');
        } catch (ApiException $e) {
            $this->assertSame(-1, $e->getCode());
        }

        // 3. 机器人永久 token（days = 0）：UserDevice.expired_at 为 null，未来多年仍可通过 User::auth()
        $bot = $this->makeUser('auth_bot', 1);
        $botToken = User::generateToken($bot, true);
        $this->assertStringStartsWith(AuthToken::PREFIX, $botToken);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($botToken));

        $botDevice = UserDevice::whereHash(md5($botToken))->first();
        $this->assertNotNull($botDevice);
        $this->assertNull($botDevice->expired_at);

        Carbon::setTestNow($now->copy()->addYears(5));
        $this->bindRequest(Request::create('/api/users/info', 'GET', [], [], [], ['HTTP_TOKEN' => $botToken]));
        Doo::load();
        $this->assertNull(Doo::userExpiredAt());
        $this->assertFalse(Doo::userExpired());
        $this->assertSame($bot->userid, User::auth()->userid);
    }

    public function test_access_token_and_app_token_delegation_with_webapi_middleware(): void
    {
        $user = $this->makeUser('delegate_user', 0);

        // 1. AccessToken（dtp_）完整链路：签发 -> WebApi/AccessToken::authorize -> User::auth() -> 响应 token 替换
        [$row, $dtpToken] = AccessToken::issue($user, 'CI Token', 7);
        $sessionCacheKey = 'access_token_session:v2:' . $row->id . ':' . md5($user->email . '|' . $user->encrypt);
        $this->cacheKeysToClean[] = $sessionCacheKey;

        $req = Request::create('/api/project/lists', 'GET', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer ' . $dtpToken,
        ]);
        $this->bindRequest($req);

        $middleware = new WebApi();
        $response = $middleware->handle($req, function () use ($user) {
            $authed = User::auth();
            $this->assertSame($user->userid, $authed->userid);
            $this->assertStringStartsWith(AuthToken::PREFIX, Doo::userToken());
            return new Response(json_encode(['token' => Doo::userToken()]), 200, ['Content-Type' => 'application/json']);
        });

        $currentDelegate = AccessToken::current();
        $this->assertNotNull($currentDelegate);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($currentDelegate['user_token']));
        $this->assertStringStartsWith(AuthToken::PREFIX, $currentDelegate['user_token']);

        $body = json_decode((string) $response->getContent(), true);
        $this->assertSame($dtpToken, $body['token'] ?? null);
        $middleware->terminate();

        // 2. AppToken（dta_）委派链路：内置 appstore 包装登录 token -> authorize -> User::auth()
        $user->refresh();
        $loginToken = User::generateToken($user, true);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($loginToken));

        $appIssued = AppToken::create($user->userid, 'appstore', $loginToken);
        $this->cacheKeysToClean[] = 'app_token:' . hash('sha256', $appIssued['token']);

        $appReq = Request::create('/api/users/info', 'GET', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer ' . $appIssued['token'],
        ]);
        $this->bindRequest($appReq);

        $appResp = $middleware->handle($appReq, function () use ($user, $loginToken) {
            $this->assertSame($user->userid, User::auth()->userid);
            $this->assertSame($loginToken, Doo::userToken());
            return new Response(json_encode(['token' => Doo::userToken()]), 200, ['Content-Type' => 'application/json']);
        });

        $appBody = json_decode((string) $appResp->getContent(), true);
        $this->assertSame($appIssued['token'], $appBody['token'] ?? null);
        $middleware->terminate();
    }

    public function test_websocket_authenticate_web_token_with_v2_and_expired_tokens(): void
    {
        $now = Carbon::create(2026, 12, 28, 12, 0, 0);
        Carbon::setTestNow($now);

        $user = $this->makeUser('ws_v2', 0);
        $token = User::generateToken($user, true);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($token));

        $service = new WebSocketService();
        $authMethod = new ReflectionMethod($service, 'authenticateWebToken');
        $authMethod->setAccessible(true);

        // 1. 有效 dtv2 token 通过校验，且结束后清理 RequestContext
        $this->assertSame($user->userid, $authMethod->invoke($service, $token, 'zh'));
        $this->assertFalse(RequestContext::has('doo_token'));

        // 2. 过期 token 被拒绝
        $expiredToken = Doo::tokenEncode($user->userid, $user->email, $user->getRawOriginal('encrypt') ?: User::whereUserid($user->userid)->value('encrypt'), 1);
        UserDevice::record($expiredToken);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($expiredToken));
        Carbon::setTestNow($now->copy()->addDays(2));
        $this->assertSame(0, $authMethod->invoke($service, $expiredToken, 'zh'));

        // 3. 篡改与旧 3DES 样式 token 被拒绝
        $legacy3des = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
        $this->assertSame(0, $authMethod->invoke($service, $legacy3des, 'zh'));
        $this->assertSame(0, $authMethod->invoke($service, $token . 'x', 'zh'));
    }

    public function test_v2_token_cache_isolation_and_app_token_evicts_legacy_3des_cache(): void
    {
        $user = $this->makeUser('cache_v2', 0);
        $legacy3des = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');

        // 1. User::generateTokenNoDevice 使用 v2 缓存键，不命中旧 3DES 缓存
        $legacyNoDeviceKey = 'user_token_no_device_' . $user->userid;
        $v2NoDeviceKey = 'user_token_no_device_v2_' . $user->userid;
        $this->cacheKeysToClean[] = $legacyNoDeviceKey;
        $this->cacheKeysToClean[] = $v2NoDeviceKey;
        Cache::put($legacyNoDeviceKey, $legacy3des, 300);

        $noDeviceToken = User::generateTokenNoDevice($user, 300);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($noDeviceToken));
        $this->assertNotSame($legacy3des, $noDeviceToken);
        $this->assertStringStartsWith(AuthToken::PREFIX, $noDeviceToken);
        $this->assertNotNull(AuthToken::decode($noDeviceToken));
        $this->assertSame($noDeviceToken, Cache::get($v2NoDeviceKey));

        // 2. AccessToken::userToken 使用 v2 缓存键，不命中旧 3DES 缓存
        [$row, $dtpToken] = AccessToken::issue($user, 'Cache V2 Token', 7);
        $legacyAccessKey = 'access_token_session:' . $row->id . ':' . md5($user->email . '|' . $user->encrypt);
        $v2AccessKey = 'access_token_session:v2:' . $row->id . ':' . md5($user->email . '|' . $user->encrypt);
        $this->cacheKeysToClean[] = $legacyAccessKey;
        $this->cacheKeysToClean[] = $v2AccessKey;
        Cache::put($legacyAccessKey, $legacy3des, 300);

        RequestContext::clean();
        AccessToken::authorize($dtpToken, 'api/project/lists');
        $delegatedUserToken = Doo::userToken();
        $this->cacheKeysToClean[] = UserDevice::ck(md5($delegatedUserToken));
        $this->assertNotSame($legacy3des, $delegatedUserToken);
        $this->assertStringStartsWith(AuthToken::PREFIX, $delegatedUserToken);
        $this->assertSame($delegatedUserToken, Cache::get($v2AccessKey));
        RequestContext::clean();

        // 3. AppToken::authorize 遇到旧 3DES 或空 user_token 时主动删除缓存并按令牌过期处理
        foreach ([$legacy3des, ''] as $staleUserToken) {
            $appToken = AppToken::PREFIX . bin2hex(random_bytes(24));
            $cacheKey = 'app_token:' . hash('sha256', $appToken);
            $this->cacheKeysToClean[] = $cacheKey;
            Cache::put($cacheKey, [
                'userid' => $user->userid,
                'appid' => 'appstore',
                'user_token' => $staleUserToken,
                'install_mark' => 'appstore',
                'scope' => 'app',
            ], AppToken::TTL);

            try {
                AppToken::authorize($appToken, 'api/users/info');
                $this->fail('Expected ApiException for stale AppToken user_token');
            } catch (ApiException $e) {
                $this->assertSame(AppToken::RET_INVALID, $e->getCode());
            }
            $this->assertFalse(Cache::has($cacheKey), '旧缓存条目必须被主动清除');
        }
    }

    public function test_websocket_auth_uses_check_token_without_touching_request_context(): void
    {
        $now = Carbon::create(2026, 12, 28, 12, 0, 0);
        Carbon::setTestNow($now);

        $httpUser = $this->makeUser('coro_http', 0);
        $wsUser = $this->makeUser('coro_ws', 0);

        $httpToken = User::generateToken($httpUser, true);
        $wsToken = User::generateToken($wsUser, true);
        $this->cacheKeysToClean[] = UserDevice::ck(md5($httpToken));
        $this->cacheKeysToClean[] = UserDevice::ck(md5($wsToken));

        // 模拟同一 Swoole Worker 中某 HTTP 协程已在 RequestContext 写入上下文
        RequestContext::clean();
        Doo::load($httpToken, 'zh');
        RequestContext::save('http_coro_sentinel', 'intact-' . $httpUser->userid);

        $service = new WebSocketService();
        $authMethod = new ReflectionMethod($service, 'authenticateWebToken');
        $authMethod->setAccessible(true);

        // 1. 缓存命中路径：WS 认证成功，且 HTTP 协程的 RequestContext 完好无损
        $this->assertSame($wsUser->userid, $authMethod->invoke($service, $wsToken, 'en'));
        $this->assertSame('intact-' . $httpUser->userid, RequestContext::get('http_coro_sentinel'));
        $this->assertSame($httpUser->userid, Doo::userId());
        $this->assertSame($httpToken, Doo::userToken());

        // 2. 缓存未命中回退查库路径：同样不读写 RequestContext / Doo
        Cache::forget(UserDevice::ck(md5($wsToken)));
        $this->assertSame($wsUser->userid, $authMethod->invoke($service, $wsToken, 'en'));
        $this->assertTrue(Cache::has(UserDevice::ck(md5($wsToken))));
        $this->assertSame('intact-' . $httpUser->userid, RequestContext::get('http_coro_sentinel'));
        $this->assertSame($httpUser->userid, Doo::userId());
        $this->assertSame($httpToken, Doo::userToken());

        // 3. UserDevice::checkToken 边界校验：空串、userid 不匹配、过期设备均返回 null
        $this->assertNull(UserDevice::checkToken(''));
        $this->assertNull(UserDevice::checkToken($wsToken, $httpUser->userid));
        $this->assertSame(md5($wsToken), UserDevice::checkToken($wsToken, $wsUser->userid));

        // 缓存未命中且设备已过期 -> 自动 forget 并返回 null
        Cache::forget(UserDevice::ck(md5($wsToken)));
        UserDevice::whereHash(md5($wsToken))->update(['expired_at' => $now->copy()->subMinute()->toDateTimeString()]);
        $this->assertNull(UserDevice::checkToken($wsToken, $wsUser->userid));
        $this->assertNull(UserDevice::whereHash(md5($wsToken))->first());
    }

    public function test_doo_so_non_token_functions_remain_operational(): void
    {
        RequestContext::clean();
        $hash1 = Doo::md5s('hello', 'salt1');
        $hash2 = Doo::md5s('hello', 'salt1');
        $this->assertNotSame('', $hash1);
        $this->assertSame($hash1, $hash2);
        $this->assertNotSame($hash1, Doo::md5s('hello', 'salt2'));

        $this->assertSame('hello', Doo::translate('hello', 'en'));
        $this->assertIsArray(Doo::macs());
        $this->assertIsString(Doo::dooSN());
        $this->assertIsString(Doo::dooVersion());
        $this->assertIsArray(Doo::license());
    }
}
