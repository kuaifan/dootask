<?php

namespace App\Http\Middleware;

@error_reporting(E_ALL & ~E_NOTICE & ~E_WARNING);

use App\Module\AccessToken;
use App\Module\AppToken;
use App\Module\Base;
use App\Module\Doo;
use App\Services\RequestContext;
use Cache;
use Closure;

class WebApi
{
    /**
     * Handle an incoming request.
     *
     * @param  \Illuminate\Http\Request  $request
     * @param  \Closure  $next
     * @return mixed
     */
    public function handle($request, Closure $next)
    {
        // 记录请求信息
        RequestContext::set('start_time', microtime(true));
        RequestContext::set('header_language', $request->header('language'));

        // 更新请求的基本URL
        RequestContext::updateBaseUrl($request);

        // 应用令牌：校验接口权限，并以令牌对应的用户身份继续
        $appToken = AppToken::fromRequest($request);
        if ($appToken !== '' && $request->is('api/*')) {
            AppToken::authorize($appToken, $request->path());
        }

        // 个人访问令牌：以令牌主人的身份继续（帐号安全相关接口除外）
        $accessToken = AccessToken::fromRequest($request);
        if ($accessToken !== '' && $request->is('api/*')) {
            AccessToken::authorize($accessToken, $request->path());
        }

        // 加载Doo类
        Doo::load();

        // 记录 PC 端活跃时间
        $userid = Doo::userId();
        if ($userid > 0 && Base::isPc()) {
            Cache::put("user_pc_active:{$userid}", time(), 60);
        }

        // 解密请求内容
        $encrypt = Doo::pgpParseStr($request->header('encrypt'));
        if ($request->isMethod('post')) {
            $version = $request->header('version');
            if ($version && version_compare($version, '0.25.48', '<')) {
                // 旧版本兼容 php://input
                parse_str($request->getContent(), $content);
                if ($content) {
                    $request->merge($content);
                }
            } elseif ($encrypt['encrypt_type'] === 'pgp' && $content = $request->input('encrypted')) {
                // 新版本解密提交的内容
                $content = Doo::pgpDecryptApi($content, $encrypt['encrypt_id']);
                if ($content) {
                    $request->merge($content);
                }
            }
        }

        // 执行下一个中间件
        $response = $next($request);

        // 应用令牌、访问令牌请求不交出背后的登录 token，响应里出现的换回请求用的令牌
        $delegate = AppToken::current() ?? AccessToken::current();
        if ($delegate !== null && $delegate['user_token'] !== '' && $content = $response->getContent()) {
            $userToken = $delegate['user_token'];
            $response->setContent(str_replace([$userToken, str_replace('/', '\/', $userToken)], $delegate['token'], $content));
        }

        // 加密返回内容
        if ($encrypt['client_type'] === 'pgp' && $content = $response->getContent()) {
            $content = Doo::pgpEncryptApi($content, $encrypt['client_key']);
            if ($content) {
                $response->setContent(json_encode(['encrypted' => $content]));
            }
        }

        // 返回响应
        return $response;
    }

    /**
     * @return void
     */
    public function terminate()
    {
        // 请求结束后清理上下文
        RequestContext::clean();
    }
}
