<?php

namespace Tests\Feature;

use App\Http\Middleware\WebApi;
use App\Module\Base;
use App\Module\E2E;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class E2EMiddlewareTest extends TestCase
{
    public function test_handshake_and_encrypted_http_request_and_response(): void
    {
        $clientKeypair = sodium_crypto_box_keypair();
        $clientSecret = sodium_crypto_box_secretkey($clientKeypair);
        $clientPub = sodium_crypto_box_publickey($clientKeypair);

        // 1. 握手
        $handshakeRes = $this->postJson('/api/e2e/handshake', [
            'pub' => E2E::base64UrlEncode($clientPub),
        ])->assertOk()->assertJsonPath('ret', 1);

        $sid = $handshakeRes->json('data.sid');
        $serverPubB64 = $handshakeRes->json('data.pub');
        $this->assertIsString($sid);
        $this->assertIsString($serverPubB64);

        $serverPub = E2E::base64UrlDecode($serverPubB64);
        $this->assertNotNull($serverPub);
        $keys = E2E::deriveKeys(sodium_crypto_scalarmult($clientSecret, $serverPub), $sid);

        // 2. 用协商密钥发起加密请求（任意接口如 users/reg/needinvite）
        $path = 'users/reg/needinvite';
        $cipher = E2E::encrypt(json_encode([]), E2E::httpAad($sid, $path), $keys['c2s']);
        $res = $this->withHeaders([E2E::HEADER_SID => $sid])
            ->postJson('/api/' . $path, ['encrypted' => $cipher])
            ->assertOk();

        // 响应体应仅包含密文信封，不泄露明文 ret/data
        $encryptedRes = $res->json('encrypted');
        $this->assertIsString($encryptedRes);
        $this->assertNull($res->json('ret'));

        // 客户端用 s2c 解密响应
        $plainJson = E2E::decrypt($encryptedRes, E2E::httpAad($sid, $path), $keys['s2c']);
        $this->assertNotNull($plainJson);
        $decoded = json_decode($plainJson, true);
        $this->assertSame(1, $decoded['ret'] ?? null);
        $this->assertArrayHasKey('enabled', $decoded['data'] ?? []);

        // 3. 模拟 Redis 会话过期 → 明文返回 -4099
        Cache::forget('E2E::session:' . $sid);
        $this->withHeaders([E2E::HEADER_SID => $sid])
            ->postJson('/api/' . $path, ['encrypted' => $cipher])
            ->assertOk()
            ->assertJsonPath('ret', E2E::RET_SESSION_EXPIRED);
    }

    public function test_tampered_ciphertext_returns_session_expired(): void
    {
        $clientKeypair = sodium_crypto_box_keypair();
        $clientPub = sodium_crypto_box_publickey($clientKeypair);

        $handshake = E2E::handshake(E2E::base64UrlEncode($clientPub));
        $sid = $handshake['sid'];

        $this->withHeaders([E2E::HEADER_SID => $sid])
            ->postJson('/api/users/reg/needinvite', ['encrypted' => 'invalid_cipher_payload'])
            ->assertOk()
            ->assertJsonPath('ret', E2E::RET_SESSION_EXPIRED);

        Cache::forget('E2E::session:' . $sid);
    }

    public function test_decrypted_payload_replaces_encrypted_field(): void
    {
        $clientKeypair = sodium_crypto_box_keypair();
        $clientSecret = sodium_crypto_box_secretkey($clientKeypair);
        $clientPub = sodium_crypto_box_publickey($clientKeypair);

        $handshake = E2E::handshake(E2E::base64UrlEncode($clientPub));
        $sid = $handshake['sid'];
        $serverPub = E2E::base64UrlDecode($handshake['pub']);
        $this->assertNotNull($serverPub);
        $keys = E2E::deriveKeys(sodium_crypto_scalarmult($clientSecret, $serverPub), $sid);

        $path = '__test/e2e-echo';
        $payload = ['hello' => '世界', 'nested' => ['a' => 1]];
        $cipher = E2E::encrypt(json_encode($payload), E2E::httpAad($sid, $path), $keys['c2s']);

        $request = Request::create(
            '/api/' . $path,
            'POST',
            [],
            [],
            [],
            [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_' . strtoupper(str_replace('-', '_', E2E::HEADER_SID)) => $sid,
            ],
            (string)json_encode(['encrypted' => $cipher]),
        );

        $response = (new WebApi())->handle($request, function (Request $req) {
            return response()->json(Base::retSuccess('ok', [
                'all' => $req->all(),
                'has_encrypted' => $req->has('encrypted'),
            ]));
        });

        $body = json_decode((string)$response->getContent(), true);
        $this->assertIsString($body['encrypted'] ?? null);

        $plainJson = E2E::decrypt($body['encrypted'], E2E::httpAad($sid, $path), $keys['s2c']);
        $this->assertNotNull($plainJson);
        $decoded = json_decode($plainJson, true);
        $this->assertSame(1, $decoded['ret'] ?? null);
        $this->assertSame($payload, $decoded['data']['all'] ?? null);
        $this->assertFalse($decoded['data']['has_encrypted'] ?? true);

        Cache::forget('E2E::session:' . $sid);
    }
}
