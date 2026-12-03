<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Models\UserAccessToken;
use App\Module\AccessToken;
use App\Module\Base;
use Request;

/**
 * @apiDefine accesstoken
 *
 * 个人访问令牌
 */
class AccesstokenController extends AbstractController
{
    /**
     * @api {get} api/accesstoken/lists 访问令牌列表
     *
     * @apiDescription 需要token身份，只列出自己的令牌，不含令牌明文
     * @apiVersion 1.0.0
     * @apiGroup accesstoken
     * @apiName lists
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {Array} data.list 令牌列表（id、name、token_suffix、expires_at、expired、last_used_at、last_used_ip、created_at）
     * @apiSuccess {Number} data.max 每人最多可创建的数量
     * @apiSuccess {Number} data.max_expire_days 有效期最长天数
     */
    public function lists()
    {
        $user = User::auth();
        $list = UserAccessToken::whereUserid($user->userid)->orderByDesc('id')->get();
        return Base::retSuccess('success', [
            'list' => $list->map(fn(UserAccessToken $row) => $row->summary())->values(),
            'max' => AccessToken::MAX_PER_USER,
            'max_expire_days' => AccessToken::MAX_EXPIRE_DAYS,
        ]);
    }

    /**
     * @api {post} api/accesstoken/create 创建访问令牌
     *
     * @apiDescription 需要token身份，令牌明文只在这里返回一次；使用时放在请求头 `Authorization: Bearer <令牌>`
     * @apiVersion 1.0.0
     * @apiGroup accesstoken
     * @apiName create
     *
     * @apiParam {String} name              令牌名称（最多 100 字）
     * @apiParam {Number} [expire_days=0]   有效期天数，0 为永久，最长 365 天
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据（令牌信息，另含 token 明文）
     */
    public function create()
    {
        $user = User::auth();
        if (!Request::isMethod('post')) {
            throw new ApiException('请求方式错误');
        }
        [$row, $token] = AccessToken::issue($user, (string)Request::input('name'), intval(Request::input('expire_days', 0)));
        return Base::retSuccess('创建成功', array_merge($row->summary(), ['token' => $token]));
    }

    /**
     * @api {post} api/accesstoken/delete 删除访问令牌
     *
     * @apiDescription 需要token身份，删除后使用该令牌的程序立即失效
     * @apiVersion 1.0.0
     * @apiGroup accesstoken
     * @apiName delete
     *
     * @apiParam {Number} id    令牌ID
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function delete()
    {
        $user = User::auth();
        $row = UserAccessToken::whereUserid($user->userid)->whereId(intval(Request::input('id')))->first();
        if (!$row) {
            throw new ApiException('访问令牌不存在');
        }
        $row->delete();
        return Base::retSuccess('删除成功', ['id' => $row->id]);
    }
}
