<?php

namespace App\Http\Middleware;

@error_reporting(E_ALL & ~E_NOTICE & ~E_WARNING);

use App\Module\AccessToken;
use App\Module\AppToken;
use App\Module\Base;
use App\Module\Doo;
use App\Module\E2E;
use App\Services\RequestContext;
use Cache;
use Closure;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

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
            AccessToken::authorize($accessToken, $request->path(), $request);
        }

        // 加载Doo类
        Doo::load();

        // 记录 PC 端活跃时间
        $userid = Doo::userId();
        if ($userid > 0 && Base::isPc()) {
            Cache::put("user_pc_active:{$userid}", time(), 60);
        }

        // 解密请求内容（仅 api/* 路由）
        $e2eSid = '';
        $e2eSession = null;
        $e2ePath = '';
        if ($request->is('api/*')) {
            $e2eSid = trim((string)$request->header(E2E::HEADER_SID, ''));
            if ($e2eSid !== '') {
                $e2eSession = E2E::getSession($e2eSid);
                if ($e2eSession === null) {
                    return response()->json(Base::retError('加密会话已失效，请重试', [], E2E::RET_SESSION_EXPIRED));
                }
                $e2ePath = E2E::normalizeApiPath($request->path());
                if ($request->isMethod('post') && $request->has('encrypted')) {
                    $cipher = $request->input('encrypted');
                    $content = is_string($cipher) ? E2E::decryptHttp($e2eSession, $e2eSid, $e2ePath, $cipher) : null;
                    if ($content === null) {
                        return response()->json(Base::retError('加密会话已失效，请重试', [], E2E::RET_SESSION_EXPIRED));
                    }
                    $request->offsetUnset('encrypted');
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

        // 加密返回内容（跳过文件下载与流式响应）
        if ($e2eSession !== null && !($response instanceof BinaryFileResponse) && !($response instanceof StreamedResponse)) {
            $content = $response->getContent();
            if (is_string($content) && $content !== '') {
                $contentType = strtolower((string)$response->headers->get('Content-Type', ''));
                $trimmed = ltrim($content);
                if (str_contains($contentType, 'json') || str_starts_with($trimmed, '{') || str_starts_with($trimmed, '[')) {
                    $cipher = E2E::encryptHttp($e2eSession, $e2eSid, $e2ePath, $content);
                    $response->setContent((string)json_encode(['encrypted' => $cipher]));
                    $response->headers->set('Content-Type', 'application/json');
                }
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
