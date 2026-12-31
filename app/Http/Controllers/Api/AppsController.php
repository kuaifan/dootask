<?php

namespace App\Http\Controllers\Api;

use App\Models\User;
use App\Module\AI;
use App\Module\AppBridge;
use App\Module\AppToken;
use App\Module\Badge;
use App\Module\Base;
use App\Module\SystemFunctions;
use Illuminate\Http\UploadedFile;
use Request;

/**
 * 插件 / 微应用相关接口。
 *
 * 动态路由（routes/web.php）：
 *   api/apps/badge/set     -> badge__set()    应用密钥鉴权，绝对设置/清除角标
 *   api/apps/badge/clear   -> badge__clear()  当前用户 token 鉴权，清除自己的角标
 *   api/apps/badge/list    -> badge__list()   当前用户 token 鉴权，拉取自己全部角标（初始同步）
 *   api/apps/functions     -> functions()     当前用户 token 鉴权，获取「系统功能」应用的功能开关
 *   api/apps/token         -> token()         当前用户 token 鉴权，签发某个应用的应用令牌
 *   api/apps/min_versions  -> min_versions()  各应用要求的最低版本
 *   api/apps/launch        -> launch()        当前用户 token 鉴权，打开浏览器里的 external 应用前签发 launch_code
 *   api/apps/launch/exchange -> launch__exchange()  桥接页用 launch_code 换应用令牌和桥接令牌
 *   api/apps/bridge/token  -> bridge__token()   桥接令牌鉴权，换新的应用令牌
 *   api/apps/bridge/command -> bridge__command() 桥接令牌鉴权，把操作转给在线的客户端主窗口
 *   api/apps/ai/capabilities -> ai__capabilities() 用户/后台服务令牌鉴权，查询主程序 AI 原子能力可用状态
 *   api/apps/ai/transcribe   -> ai__transcribe()   用户/后台服务令牌鉴权，音频转文字（复用主程序语音模型）
 */
class AppsController extends AbstractController
{
    /**
     * @api {post} api/apps/badge/set 设置角标（应用密钥鉴权）
     *
     * @apiDescription 由插件服务端使用 APP_SECRET 调用，对 (appid, 菜单, 每个 userid) 绝对设置角标（幂等覆盖）。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName badge__set
     *
     * @apiParam {String} appid     应用ID
     * @apiParam {String} secret    应用密钥（APP_SECRET）
     * @apiParam {Number|Number[]} userid   目标用户ID（单个或数组）
     * @apiParam {String} [menu_key]    菜单稳定标识；留空表示该应用第一个菜单
     * @apiParam {Number} [count=0]     角标数字
     * @apiParam {Boolean} [dot=false]  是否显示红点（count=0 且 dot=false 即清除）
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     */
    public function badge__set()
    {
        $rawAppId = Request::input('appid', '');
        $rawSecret = Request::input('secret', '');
        $rawMenuKey = Request::input('menu_key', '');
        return Base::retSuccess('success', Badge::set(
            is_scalar($rawAppId) ? trim((string)$rawAppId) : '',
            is_scalar($rawSecret) ? trim((string)$rawSecret) : '',
            Request::input('userid'),
            is_scalar($rawMenuKey) ? trim((string)$rawMenuKey) : '',
            Request::input('count', 0),
            Request::input('dot', false)
        ));
    }

    /**
     * @api {post} api/apps/badge/clear 清除角标（当前用户 token 鉴权）
     *
     * @apiDescription 供前端在 badge_clear_on_open=true 的菜单打开时调用，清除当前用户在该应用该菜单的角标。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName badge__clear
     *
     * @apiParam {String} appid         应用ID
     * @apiParam {String} [menu_key]    菜单稳定标识；留空表示该应用第一个菜单
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     */
    public function badge__clear()
    {
        $user = User::auth();
        $rawAppId = Request::input('appid', '');
        $rawMenuKey = Request::input('menu_key', '');
        return Base::retSuccess('success', Badge::clearForUser(
            (int)$user->userid,
            is_scalar($rawAppId) ? trim((string)$rawAppId) : '',
            is_scalar($rawMenuKey) ? trim((string)$rawMenuKey) : ''
        ));
    }

    /**
     * @api {get} api/apps/badge/list 拉取自己全部角标
     *
     * @apiDescription 供前端初始同步：返回当前用户全部应用（插件 + 自定义微应用）的角标快照。
     *  数据结构 app_id => menu_key => {count, dot}，与前端 store 的 map 结构一致。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName badge__list
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     */
    public function badge__list()
    {
        $user = User::auth();
        return Base::retSuccess('success', Badge::userBadges((int)$user->userid));
    }

    /**
     * @api {get} api/apps/functions 获取系统功能开关
     *
     * @apiDescription 需要token身份。返回「系统功能」应用是否已安装，以及工作报告、日历、我的收藏、最近打开、签到打卡的启用状态。
     *  应用未安装时全部为 false；前端据此统一显示或隐藏这些功能的入口。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName functions
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {Boolean} data.installed     应用是否已安装
     * @apiSuccess {Object} data.functions      功能开关（report/calendar/favorite/recent/checkin => Boolean）
     */
    public function functions()
    {
        User::auth();
        return Base::retSuccess('success', SystemFunctions::status());
    }

    /**
     * @api {get} api/apps/token 签发应用令牌
     *
     * @apiDescription 需要token身份。给当前用户签发某个已安装应用的应用令牌，有效期 2 小时；
     *  应用拿它调用自己的后端和主程序接口（Authorization: Bearer），只能调用应用 permissions 声明过的接口。
     *  用户退出登录、应用卸载或更新后令牌失效。应用令牌本身不能调用此接口（应用商店除外）。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName token
     *
     * @apiParam {String} appid     应用ID
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.token          应用令牌
     * @apiSuccess {String} data.expired_at     过期时间
     * @apiSuccess {Number} data.expires_in     剩余有效秒数
     */
    public function token()
    {
        $user = User::auth();
        $rawAppId = Request::input('appid', '');
        return Base::retSuccess('success', AppToken::issue(
            (int)$user->userid,
            is_scalar($rawAppId) ? trim((string)$rawAppId) : ''
        ));
    }

    /**
     * @api {post} api/apps/service_token 签发应用后台服务令牌
     *
     * @apiDescription 由插件服务端凭应用独立密钥（APP_SECRET）调用，无需用户登录态。
     *  签发有效期 2 小时的应用后台服务令牌（dts_ 前缀），用于无人值守后台任务调用主程序接口（Authorization: Bearer）；
     *  只能调用应用 config.yml 中 service_permissions 声明且主程序显式准入的接口。应用卸载或更新后令牌失效。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName service_token
     *
     * @apiParam {String} appid     应用ID（容器环境变量 DOOTASK_APP_ID）
     * @apiParam {String} secret    应用密钥（容器环境变量 APP_SECRET）
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.token          应用后台服务令牌
     * @apiSuccess {String} data.expired_at     过期时间
     * @apiSuccess {Number} data.expires_in     剩余有效秒数
     */
    public function service_token()
    {
        $rawAppId = Request::input('appid', '');
        $rawSecret = Request::input('secret', '');
        return Base::retSuccess('success', AppToken::issueService(
            is_scalar($rawAppId) ? trim((string)$rawAppId) : '',
            is_scalar($rawSecret) ? trim((string)$rawSecret) : ''
        ));
    }

    /**
     * @api {get} api/apps/min_versions 应用最低版本
     *
     * @apiDescription 返回主程序要求的各应用最低版本，低于这个版本的应用不能打开窗口、不加载扩展。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName min_versions
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据（{appid: 最低版本}）
     */
    public function min_versions()
    {
        return Base::retSuccess('success', (object)config('dootask.app_min_versions', []));
    }

    /**
     * @api {post} api/apps/launch 签发启动码
     *
     * @apiDescription 需要token身份。在浏览器里打开 external 应用前调用，返回 60 秒内有效、只能用一次的 launch_code，
     *  拼在打开地址的 dootask_launch 参数上，由应用页面里的 SDK 交给桥接页换取应用令牌。打开的地址必须在应用登记的域名里。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName launch
     *
     * @apiParam {String} appid     应用ID
     * @apiParam {String} key       入口 key
     * @apiParam {String} url       打开的地址
     * @apiParam {String} [theme]       当前主题（light、dark），桥接页照这个显示
     * @apiParam {String} [language]    当前语言
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.code   启动码
     */
    public function launch()
    {
        $user = User::auth();
        $code = AppBridge::launch((int)$user->userid, trim(Request::input('appid', '')), trim(Request::input('key', '')), trim(Request::input('url', '')), [
            'theme' => Request::input('theme') === 'dark' ? 'dark' : 'light',
            'language' => trim(Request::input('language', '')),
        ]);
        return Base::retSuccess('success', ['code' => $code]);
    }

    /**
     * @api {post} api/apps/launch/exchange 用启动码换令牌
     *
     * @apiDescription 桥接页（/bridge）调用，不需要登录。校验启动码没过期、没用过，应用页面的域名和打开时一致；
     *  通过后返回应用令牌（交给应用）和桥接令牌（桥接页自己用，有效期 7 天，换应用令牌时顺延）。失败返回 ret=-1。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName launch__exchange
     *
     * @apiParam {String} code      启动码
     * @apiParam {String} origin    应用页面的 origin
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.appid          应用ID
     * @apiSuccess {String} data.key            入口 key
     * @apiSuccess {String} data.origin         应用页面的 origin
     * @apiSuccess {String} data.theme          打开时的主题
     * @apiSuccess {String} data.language       打开时的语言
     * @apiSuccess {String} data.token          应用令牌
     * @apiSuccess {Number} data.expires_in     应用令牌剩余有效秒数
     * @apiSuccess {String} data.bridge_token   桥接令牌
     */
    public function launch__exchange()
    {
        return Base::retSuccess('success', AppBridge::exchange(trim(Request::input('code', '')), trim(Request::input('origin', ''))));
    }

    /**
     * @api {get} api/apps/bridge/token 桥接页换应用令牌
     *
     * @apiDescription 桥接令牌鉴权（Authorization: Bearer）。给桥接令牌所属的应用换一个新的应用令牌，同时顺延桥接令牌。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName bridge__token
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.token          应用令牌
     * @apiSuccess {String} data.expired_at     过期时间
     * @apiSuccess {Number} data.expires_in     剩余有效秒数
     */
    public function bridge__token()
    {
        return Base::retSuccess('success', AppBridge::renew());
    }

    /**
     * @api {post} api/apps/bridge/command 转发主程序操作
     *
     * @apiDescription 桥接令牌鉴权（Authorization: Bearer）。把打开任务、会话等操作经 WebSocket 转给用户在线的客户端主窗口；
     *  返回送达的窗口数，为 0 时桥接页改为打开主程序的深度链接。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName bridge__command
     *
     * @apiParam {String} name      命令名（task.open、task.add、dialog.open、dialog.openUser、group.create、meeting.create、meeting.join、search.open、ai.open、microapp.open）
     * @apiParam {Object} [arg]     命令参数
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {Number} data.delivered  送达的窗口数
     */
    public function bridge__command()
    {
        return Base::retSuccess('success', ['delivered' => AppBridge::command(trim(Request::input('name', '')), Request::input('arg'))]);
    }

    /**
     * @api {get} api/apps/ai/capabilities 查询主程序 AI 原子能力可用状态
     *
     * @apiDescription 支持用户令牌（permissions）或后台服务令牌（service_permissions）调用，返回 AI 助手安装状态及语音转文字模型是否已配置。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName ai__capabilities
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {Boolean} data.ai_installed      是否已安装 AI 助手
     * @apiSuccess {Boolean} data.voice_configured  是否已配置语音转文字模型
     * @apiSuccess {Number} data.max_audio_bytes    单次音频转写字节上限
     */
    public function ai__capabilities()
    {
        if (!AppToken::isService('apps/ai/capabilities')) {
            User::auth();
        }
        return Base::retSuccess('success', AI::audioCapabilities());
    }

    /**
     * @api {post} api/apps/ai/transcribe 音频转文字（供插件后台/前端复用主程序语音模型）
     *
     * @apiDescription 支持用户令牌（permissions: apps/ai/transcribe）或后台服务令牌（service_permissions: apps/ai/transcribe）调用。
     *  以 multipart/form-data 上传单个音频文件（最大 25MB），复用管理员在「AI 助手」中配置的 voice 模型完成转写，
     *  自动计入主程序 AI 用量，插件无需另配 API Key。
     * @apiVersion 1.0.0
     * @apiGroup apps
     * @apiName ai__transcribe
     *
     * @apiParam {File} file            音频文件（mp3/m4a/wav/webm/ogg/flac/mp4 等，最大 25MB）
     * @apiParam {String} [language]    可选语言提示（如 zh、en）
     * @apiParam {String} [prompt]      可选上下文热词提示（如会议主题、参会人姓名，最多 800 字符）
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.text   转写后的文本内容
     */
    public function ai__transcribe()
    {
        if (!AppToken::isService('apps/ai/transcribe')) {
            User::auth();
        }

        $file = Request::file('file');
        if (!($file instanceof UploadedFile) || !$file->isValid()) {
            return Base::retError('请上传有效的音频文件');
        }

        $size = (int)$file->getSize();
        if ($size <= 0) {
            return Base::retError('音频文件内容为空');
        }
        if ($size > AI::TRANSCRIBE_MAX_BYTES) {
            return Base::retError('单次转写音频不能超过 25MB');
        }

        $ext = AI::resolveAudioExtension($file);
        if ($ext === '') {
            return Base::retError('不支持的音频格式');
        }

        $extParams = [];
        $language = trim((string)Request::input('language', ''));
        if ($language !== '' && preg_match('/^[a-zA-Z]{2,8}(?:[-_][a-zA-Z0-9]{2,8})?$/', $language)) {
            $extParams['language'] = $language;
        }
        $prompt = trim((string)Request::input('prompt', ''));
        if ($prompt !== '') {
            $extParams['prompt'] = mb_substr($prompt, 0, 800);
        }

        return AI::transcribeUploadedFile($file, $ext, $extParams);
    }
}
