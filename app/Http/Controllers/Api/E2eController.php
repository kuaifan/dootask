<?php

namespace App\Http\Controllers\Api;

use App\Module\Base;
use App\Module\E2E;
use Request;

/**
 * @apiDefine e2e
 *
 * 传输加密会话
 */
class E2eController extends AbstractController
{
    /**
     * @api {post} api/e2e/handshake 加密会话握手
     *
     * @apiDescription 客户端提交临时 X25519 公钥，协商双向对称会话密钥（XChaCha20-Poly1305）
     * @apiVersion 1.0.0
     * @apiGroup e2e
     * @apiName handshake
     *
     * @apiParam {String} pub    客户端临时 X25519 公钥（32 字节 Base64URL 编码）
     *
     * @apiSuccess {Number} ret       返回状态码（1正确、0错误）
     * @apiSuccess {String} msg       返回信息
     * @apiSuccess {Object} data      会话信息
     * @apiSuccess {String} data.sid  会话 ID（后续请求通过请求头 X-E2E-Sid 携带）
     * @apiSuccess {String} data.pub  服务端临时 X25519 公钥（32 字节 Base64URL 编码）
     * @apiSuccess {Number} data.ttl  会话有效期（秒）
     */
    public function handshake()
    {
        $this->assertPost();
        $clientPub = (string)Request::input('pub', '');
        return Base::retSuccess('success', E2E::handshake($clientPub));
    }
}
