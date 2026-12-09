<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Module\E2E;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class E2ETest extends TestCase
{
    public function test_cross_language_vector_matches_noble_js(): void
    {
        $clientPriv = hex2bin('0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20');
        $serverPriv = hex2bin('6465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f80818283');
        $sid = '0123456789abcdef0123456789abcdef';
        $nonce = hex2bin('c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedf');

        $clientPub = sodium_crypto_scalarmult_base($clientPriv);
        $serverPub = sodium_crypto_scalarmult_base($serverPriv);
        $this->assertSame('B6N8vBQgk8i3VdwbEOhstCY3StFqqFPtC9_AsrhtHHw', E2E::base64UrlEncode($clientPub));
        $this->assertSame('fZwkMWU5glwYluV_KBl3Rnk85gy-461H2p0HuF-lXio', E2E::base64UrlEncode($serverPub));

        $shared = sodium_crypto_scalarmult($serverPriv, $clientPub);
        $this->assertSame('148ec3d260615114e3d25c79551b7809f4716199beb8b04dd775cf146ca7ef3e', bin2hex($shared));

        $keys = E2E::deriveKeys($shared, $sid);
        $this->assertSame('31e7ab8f003f04dd6d2ab5def01aaf31657199fca5fe6fafe3783403e0ab6142', bin2hex($keys['c2s']));
        $this->assertSame('bafd5cdf3c5b33c3d718b413317fa9d1e33607a0b5a06a9b4826911697022d1a', bin2hex($keys['s2c']));

        $httpWire = 'yMnKy8zNzs_Q0dLT1NXW19jZ2tvc3d7fiuzgHz0bAWHNwkLP0G-fz35ez_fwu5_5qDaVixw508rFG9gcl5dWCiE';
        $this->assertSame($httpWire, E2E::encrypt('{"hello":"世界","n":42}', E2E::httpAad($sid, 'api/dialog/msg/sendtext'), $keys['c2s'], $nonce));
        $this->assertSame(['hello' => '世界', 'n' => 42], E2E::decryptHttp($keys, $sid, 'api/dialog/msg/sendtext', $httpWire));

        $wsWire = 'yMnKy8zNzs_Q0dLT1NXW19jZ2tvc3d7fWqxAskGTawUwEhfsg74zKVhAdyGfjenk6AOmo61hqCy5w9ml3SdCPQIfRNmCkxWg';
        $this->assertSame($wsWire, E2E::encrypt('{"type":"dialog","msg":"你好"}', E2E::wsAad($sid), $keys['s2c'], $nonce));
        $this->assertSame('{"type":"dialog","msg":"你好"}', E2E::decrypt($wsWire, E2E::wsAad($sid), $keys['s2c']));
    }

    public function test_handshake_http_and_ws_roundtrip(): void
    {
        $clientKeypair = sodium_crypto_box_keypair();
        $clientSecret = sodium_crypto_box_secretkey($clientKeypair);
        $clientPub = sodium_crypto_box_publickey($clientKeypair);

        $handshake = E2E::handshake(E2E::base64UrlEncode($clientPub));
        $this->assertTrue(E2E::isValidSid($handshake['sid']));
        $this->assertSame(E2E::SESSION_TTL, $handshake['ttl']);

        $serverPub = E2E::base64UrlDecode($handshake['pub']);
        $this->assertNotNull($serverPub);
        $clientKeys = E2E::deriveKeys(sodium_crypto_scalarmult($clientSecret, $serverPub), $handshake['sid']);

        $session = E2E::getSession($handshake['sid']);
        $this->assertNotNull($session);
        $this->assertSame($clientKeys['c2s'], $session['c2s']);
        $this->assertSame($clientKeys['s2c'], $session['s2c']);

        // HTTP 上行加密与解密
        $reqCipher = E2E::encrypt(json_encode(['email' => 'a@b.com', 'password' => 'secret']), E2E::httpAad($handshake['sid'], 'users/login'), $clientKeys['c2s']);
        $this->assertSame(['email' => 'a@b.com', 'password' => 'secret'], E2E::decryptHttp($session, $handshake['sid'], 'api/users/login', $reqCipher));

        // 跨路径 AAD 校验失败
        $this->assertNull(E2E::decryptHttp($session, $handshake['sid'], 'api/users/info', $reqCipher));

        // HTTP 下行加密与解密
        $resCipher = E2E::encryptHttp($session, $handshake['sid'], 'api/users/login', '{"ret":1,"data":{"ok":true}}');
        $this->assertSame('{"ret":1,"data":{"ok":true}}', E2E::decrypt($resCipher, E2E::httpAad($handshake['sid'], 'users/login'), $clientKeys['s2c']));

        // WS 绑定、加密、续期、解绑
        $fd = 999991;
        $this->assertTrue(E2E::bindWs($fd, $handshake['sid']));
        $this->assertSame($handshake['sid'], E2E::getWsSid($fd));
        $wsCipher = E2E::encryptWs($handshake['sid'], ['type' => 'dialog', 'id' => 123]);
        $this->assertNotNull($wsCipher);
        $this->assertSame('{"type":"dialog","id":123}', E2E::decrypt($wsCipher, E2E::wsAad($handshake['sid']), $clientKeys['s2c']));
        E2E::refreshWs($fd);
        $this->assertSame($handshake['sid'], E2E::getWsSid($fd));
        E2E::unbindWs($fd);
        $this->assertNull(E2E::getWsSid($fd));

        Cache::forget('E2E::session:' . $handshake['sid']);
    }

    public function test_handshake_rejects_invalid_and_low_order_public_keys(): void
    {
        try {
            E2E::handshake('not-valid');
            $this->fail('Expected ApiException for short public key');
        } catch (ApiException $e) {
            $this->assertSame('无效的客户端公钥', $e->getMessage());
        }

        try {
            E2E::handshake(E2E::base64UrlEncode(str_repeat("\x00", 32)));
            $this->fail('Expected ApiException for all-zero public key');
        } catch (ApiException $e) {
            $this->assertSame('密钥协商失败', $e->getMessage());
        }
    }
}
