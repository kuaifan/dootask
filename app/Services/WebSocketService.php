<?php

namespace App\Services;

@error_reporting(E_ALL & ~E_NOTICE & ~E_WARNING);

use App\Models\User;
use App\Models\UserDevice;
use App\Models\WebSocket;
use App\Module\AuthToken;
use App\Module\Base;
use App\Module\E2E;
use App\Module\Table\OnlineData;
use App\Tasks\PushTask;
use Cache;
use Hhxsv5\LaravelS\Swoole\Task\Task;
use Hhxsv5\LaravelS\Swoole\WebSocketHandlerInterface;
use Swoole\Http\Request;
use Swoole\WebSocket\Frame;
use Swoole\WebSocket\Server;

/**
 * @see https://wiki.swoole.com/#/start/start_ws_server
 */
class WebSocketService implements WebSocketHandlerInterface
{
    /**
     * WebSocketService constructor.
     */
    public function __construct()
    {

    }

    /**
     * 连接建立时触发
     * @param Server $server
     * @param Request $request
     * @return void
     */
    public function onOpen(Server $server, Request $request)
    {
        $fd = $request->fd;
        $get = Base::newTrim($request->get);
        $action = is_array($get) ? ($get['action'] ?? '') : '';
        E2E::unbindWs($fd);
        switch ($action) {
            /**
             * 网页访问
             */
            case 'web':
                {
                    $userid = $this->authenticateWebToken(
                        (string)($get['token'] ?? ''),
                        (string)($get['language'] ?? '')
                    );
                    if ($userid > 0) {
                        // 用户正常
                        $server->push($fd, Base::array2json([
                            'type' => 'open',
                            'data' => [
                                'fd' => $fd,
                                'ud' => $userid,
                            ],
                        ]));
                        $this->userOn($fd, $userid, $get['platform'] ?? 'web');
                    } else {
                        // 用户不存在
                        $server->push($fd, Base::array2json([
                            'type' => 'error',
                            'data' => [
                                'error' => 'No member'
                            ],
                        ]));
                        $server->close($fd);
                    }
                }
                break;

            default:
                break;
        }
    }

    /**
     * 校验 web 通道连接 token（纯局部变量校验，不读写 Doo / RequestContext，避免 Swoole 并发协程串扰）
     * @param string $token
     * @param string $language
     * @return int 校验通过返回 userid，失败返回 0
     */
    protected function authenticateWebToken(string $token, string $language = ''): int
    {
        if ($token === '') {
            return 0;
        }
        $decoded = AuthToken::decode($token);
        if ($decoded === null) {
            return 0;
        }
        $userid = $decoded['userid'];
        if ($userid <= 0 || AuthToken::isExpired($decoded['expired_at'])) {
            return 0;
        }
        if (UserDevice::checkToken($token, $userid, $decoded['expired_at']) === null) {
            return 0;
        }
        $user = User::whereUserid($userid)
            ->whereEmail($decoded['email'])
            ->whereEncrypt($decoded['encrypt'])
            ->whereNull('disable_at')
            ->first(['userid', 'identity', 'disable_at']);
        if (!$user || $user->isDisable(true)) {
            return 0;
        }
        return $userid;
    }

    /**
     * 收到消息时触发
     * @param Server $server
     * @param Frame $frame
     * @return void
     */
    public function onMessage(Server $server, Frame $frame)
    {
        $msg = Base::json2array($frame->data);
        $type = $msg['type'];                       // 消息类型
        $data = $msg['data'];                       // 消息详情
        $msgId = $msg['msgId'] ?? $msg['msg_id'];   // 消息ID（用于回调）

        // 处理消息
        $reData = [];
        switch ($type) {
            // 收到回执
            case 'receipt':
                return;

            // 握手信息
            case 'handshake':
                // 续期加密绑定
                E2E::refreshWs($frame->fd);
                // 更新 PC 端活跃时间
                $row = WebSocket::whereFd($frame->fd)->first();
                if ($row && Base::isPc($row->platform)) {
                    Cache::put("user_pc_active:{$row->userid}", time(), 60);
                }
                break;

            // 访问状态
            case 'path':
                $row = WebSocket::whereFd($frame->fd)->first();
                if ($row) {
                    $pathNew = $data['path'];
                    $pathOld = $row->path;
                    $row->path = $pathNew;
                    $row->save();
                    if (preg_match("/^\/single\/file\/\d+$/", $pathOld)) {
                        $this->pushPath($pathOld);
                    }
                    if (preg_match("/^\/single\/file\/\d+$/", $pathNew)) {
                        $this->pushPath($pathNew);
                    }
                }
                return;

            // 加密参数
            case 'encrypt':
                $sid = trim((string)($data['sid'] ?? ''));
                if ($sid === '') {
                    E2E::unbindWs($frame->fd);
                } elseif (!E2E::bindWs($frame->fd, $sid)) {
                    $server->push($frame->fd, Base::array2json(['type' => 'e2e_reset']));
                }
                return;

            // AI 助手页面操作结果回包（由 assistant/operation/dispatch 派发，前端执行后回传）
            case 'operationResult':
                $requestId = trim($data['requestId'] ?? '');
                if ($requestId !== '') {
                    $row = WebSocket::whereFd($frame->fd)->first();
                    Cache::put("ai_op_result:{$requestId}", [
                        'userid' => $row?->userid ?: 0,
                        'success' => !empty($data['success']),
                        'result' => $data['result'] ?? null,
                        'error' => $data['error'] ?? null,
                    ], 60);
                }
                return;
        }

        // 返回消息
        if ($msgId) {
            PushTask::push([
                'fd' => $frame->fd,
                'msg' => [
                    'type' => 'receipt',
                    'msgId' => $msgId,
                    'data' => $reData,
                ]
            ]);
        }
    }

    /**
     * 关闭连接时触发
     * @param Server $server
     * @param $fd
     * @param $reactorId
     * @return void
     */
    public function onClose(Server $server, $fd, $reactorId)
    {
        E2E::unbindWs($fd);
        $this->userOff($fd);
    }

    /** ****************************************************************************** */
    /** ****************************************************************************** */
    /** ****************************************************************************** */

    /**
     * 用户上线
     * @param $fd
     * @param $userid
     * @param $platform
     * @return void
     */
    private function userOn($fd, $userid, $platform = 'web')
    {
        // 校验平台类型
        if (!in_array($platform, ['android', 'ios', 'win', 'mac', 'web'])) {
            $platform = 'web';
        }
        WebSocket::updateInsert([
            'key' => md5($fd . '@' . $userid)
        ], [
            'fd' => $fd,
            'userid' => $userid,
            'platform' => $platform,
        ]);
        OnlineData::online($userid);
        // PC 端上线时更新活跃时间
        if (Base::isPc($platform)) {
            Cache::put("user_pc_active:{$userid}", time(), 60);
        }
    }

    /**
     * 用户下线
     * @param $fd
     * @return void
     */
    private function userOff($fd)
    {
        $paths = [];
        WebSocket::whereFd($fd)->chunk(10, function($list) use (&$paths) {
            /** @var WebSocket $item */
            foreach ($list as $item) {
                $item->delete();
                if ($item->userid) {
                    OnlineData::offline($item->userid);
                }
                if ($item->path && str_starts_with($item->path, "/single/file/")) {
                    $paths[$item->path] = $item->path;
                }
            }
        });
        foreach ($paths as $path) {
            $this->pushPath($path);
        }
    }

    /**
     * 通知相同访问路径的用户
     * @param $path
     */
    private function pushPath($path)
    {
        $array = WebSocket::wherePath($path)->pluck('userid')->toArray();
        if ($array) {
            $userids = array_values(array_filter(array_unique($array)));
            $params = [
                'userid' => $userids,
                'msg' => [
                    'type' => 'path',
                    'data' => [
                        'path' => $path,
                        'userids' => $userids
                    ],
                ]
            ];
            $task = new PushTask($params, false);
            Task::deliver($task);
        }
    }
}
