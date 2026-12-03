<?php

namespace App\Module;

use App\Exceptions\ApiException;
use App\Models\WebSocket;
use App\Tasks\PushTask;
use Cache;

/**
 * 浏览器里的 external 应用桥接（contract 第 3.4 节、plan 第 9 节）
 *
 * - 主程序打开 external 入口时签发 launch_code（60 秒、一次性），绑定用户的登录会话、应用、入口和打开的目标域名；
 * - 应用页面里的 SDK 把 code 交给隐藏的桥接 iframe（/bridge），桥接页换成应用令牌（交给应用）和桥接令牌（自己留着）；
 * - 桥接页用桥接令牌续应用令牌、把「操作主程序」转给用户在线的客户端主窗口。
 */
class AppBridge
{
    /** launch_code 有效期（秒） */
    private const CODE_TTL = 60;

    /** 能转给主窗口的命令（主程序 shell/commands.ts 里的命令名） */
    private const COMMANDS = ['task.open', 'task.add', 'dialog.open', 'dialog.openUser', 'group.create', 'meeting.create', 'meeting.join', 'search.open', 'ai.open', 'microapp.open'];

    /**
     * 签发 launch_code
     *
     * @param int $userid
     * @param string $appId
     * @param string $key 入口 key
     * @param string $url 打开的地址
     * @param array{theme: string, language: string} $prefs 打开时的主题和语言，桥接页照这个显示
     * @return string
     */
    public static function launch(int $userid, string $appId, string $key, string $url, array $prefs): string
    {
        Apps::isInstalledThrow($appId);
        $origin = Apps::originOf($url);
        if ($origin === null || !in_array($origin, Apps::origins($appId))) {
            throw new ApiException('打开的地址不在应用登记的域名里');
        }
        $userToken = Doo::userToken();
        if ($userToken === '') {
            throw new ApiException('请登录后继续...', [], -1);
        }
        $code = bin2hex(random_bytes(24));
        Cache::put(self::codeKey($code), [
            'userid' => $userid,
            'appid' => $appId,
            'key' => $key,
            'origin' => $origin,
            'user_token' => $userToken,
            'theme' => $prefs['theme'],
            'language' => $prefs['language'],
        ], self::CODE_TTL);
        return $code;
    }

    /**
     * 用 launch_code 换应用令牌和桥接令牌
     *
     * @param string $code
     * @param string $origin 嵌入桥接页的应用页面 origin（桥接页从 postMessage 的 event.origin 取）
     * @return array
     */
    public static function exchange(string $code, string $origin): array
    {
        $cacheKey = self::codeKey($code);
        $payload = $code === '' ? null : Cache::get($cacheKey);
        // forget 成功的那一次才算用掉，同一个 code 并发换取只有一个能成
        if (!is_array($payload) || !Cache::forget($cacheKey)) {
            throw new ApiException('启动码无效或已过期，请从 DooTask 重新打开应用', [], AppToken::RET_INVALID);
        }
        if ($origin !== $payload['origin'] || !in_array($origin, Apps::origins($payload['appid']))) {
            throw new ApiException('应用页面的域名和启动码不符', [], AppToken::RET_INVALID);
        }
        $appToken = AppToken::create($payload['userid'], $payload['appid'], $payload['user_token']);
        $bridgeToken = AppToken::create($payload['userid'], $payload['appid'], $payload['user_token'], 'bridge');
        return [
            'appid' => $payload['appid'],
            'key' => $payload['key'],
            'origin' => $payload['origin'],
            'theme' => $payload['theme'],
            'language' => $payload['language'],
            'token' => $appToken['token'],
            'expires_in' => $appToken['expires_in'],
            'bridge_token' => $bridgeToken['token'],
        ];
    }

    /**
     * 桥接页换新的应用令牌，同时顺延桥接令牌
     *
     * @return array{token: string, expired_at: string, expires_in: int}
     */
    public static function renew(): array
    {
        $current = self::currentBridge();
        AppToken::touchBridge();
        return AppToken::create($current['userid'], $current['appid'], $current['user_token']);
    }

    /**
     * 把命令转给用户在线的客户端主窗口（Electron），返回送达的连接数；为 0 时桥接页改为打开深度链接
     *
     * @param string $name 命令名
     * @param mixed $arg 命令参数
     * @return int
     */
    public static function command(string $name, mixed $arg): int
    {
        $current = self::currentBridge();
        if (!in_array($name, self::COMMANDS)) {
            throw new ApiException('不支持的操作');
        }
        $fds = WebSocket::whereUserid($current['userid'])->whereIn('platform', ['win', 'mac'])->pluck('fd')->filter()->values()->toArray();
        if (empty($fds)) {
            return 0;
        }
        PushTask::push([
            'fd' => $fds,
            'msg' => [
                'type' => 'appCommand',
                'data' => [
                    'appid' => $current['appid'],
                    'name' => $name,
                    'arg' => $arg,
                ],
            ],
        ], false);
        return count($fds);
    }

    /**
     * 桥接页 CSP 的 frame-ancestors：已安装应用登记域名的并集
     *
     * @return string
     */
    public static function frameAncestors(): string
    {
        $origins = [];
        foreach (Apps::installedIds() as $appId) {
            $origins = array_merge($origins, Apps::origins($appId));
        }
        $origins = array_values(array_unique($origins));
        return $origins ? implode(' ', $origins) : "'none'";
    }

    /**
     * 当前请求的桥接令牌信息
     *
     * @return array{token: string, userid: int, appid: string, user_token: string, scope: string}
     */
    private static function currentBridge(): array
    {
        $current = AppToken::current();
        if ($current === null || $current['scope'] !== 'bridge') {
            throw new ApiException('请使用桥接令牌访问', [], AppToken::RET_INVALID);
        }
        return $current;
    }

    private static function codeKey(string $code): string
    {
        return 'app_launch:' . hash('sha256', $code);
    }
}
