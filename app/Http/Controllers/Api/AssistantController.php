<?php

namespace App\Http\Controllers\Api;

use App\Models\AiAssistantFeedback;
use App\Models\AiConversation;
use App\Models\AiMessage;
use App\Models\AiAssistantSearchLog;
use App\Models\AiAssistantSession;
use App\Models\User;
use App\Models\WebSocket;
use App\Models\WebSocketDialogMsg;
use App\Module\AI;
use App\Module\AiAgent\AgentClient;
use App\Module\AiAgent\AgentService;
use App\Module\AiAgent\CardService;
use App\Module\AiEmployee\AssistantChat;
use App\Module\Apps;
use App\Module\Base;
use App\Tasks\PushTask;
use Cache;
use Illuminate\Support\Str;
use Request;

/**
 * @apiDefine assistant
 *
 * 助手
 */
class AssistantController extends AbstractController
{
    public function __construct()
    {
        Apps::isInstalledThrow('ai');
    }

    /**
     * @api {post} api/assistant/auth 生成授权码
     *
     * @apiDescription 需要token身份，生成 AI 流式会话的 stream_key
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName auth
     *
     * @apiParam {String} model_type  模型类型
     * @apiParam {String} model_name  模型名称
     * @apiParam {JSON} context       上下文数组
     * @apiParam {String} [locale]    ai-kb 检索语种：zh、en（缺省取请求语言 language，包含 zh 视为 zh，否则 en）
     * @apiParam {String} [session_id] 前端会话ID（透传给 AI 服务作 context_key，用于检索打点关联）
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.stream_key 流式会话凭证
     */
    public function auth()
    {
        $user = User::auth();
        $user->checkChatInformation();

        $modelType = trim(Request::input('model_type', ''));
        $modelName = trim(Request::input('model_name', ''));
        $contextInput = Request::input('context', []);
        $locale = trim(Request::input('locale', '')) ?: trim(Base::headerOrInput('language'));
        $locale = str_contains(strtolower($locale), 'zh') ? 'zh' : 'en';
        $contextKey = mb_substr(trim(Request::input('session_id', '')), 0, 100);

        // 当前用户 WebSocket fd：供 AI 经 doo page 操作本人浏览器（页面操作用）。
        // 复用 operation__dispatch 同款归属校验：在表即在线、归属即本人，否则置 0。
        $fd = intval(Base::headerOrInput('fd'));
        if ($fd > 0 && intval(WebSocket::whereFd($fd)->value('userid')) !== intval($user->userid)) {
            $fd = 0;
        }

        // 灰度判定（参考 config/ai.php）：总开关 + canary 白名单
        $ragEnabled = AI::ragEnabledFor((int) $user->userid);

        return AI::createStreamKey($modelType, $modelName, $contextInput, $locale, $ragEnabled, $contextKey, $fd);
    }

    /**
     * @api {get} api/assistant/models 获取AI模型
     *
     * @apiDescription 获取所有AI机器人模型设置
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName models
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function models()
    {
        $setting = Base::setting('aibotSetting');
        $setting = array_filter($setting, function ($value, $key) {
            return str_ends_with($key, '_models') || str_ends_with($key, '_model');
        }, ARRAY_FILTER_USE_BOTH);

        return Base::retSuccess('success', $setting ?: json_decode('{}'));
    }

    /**
     * @api {post} api/assistant/match-elements 元素向量匹配
     *
     * @apiDescription 通过向量相似度匹配页面元素，用于智能查找与查询语义相关的元素
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName match_elements
     *
     * @apiParam {String} query     搜索关键词
     * @apiParam {Array} elements   元素列表，每个元素包含 ref 和 name 字段
     * @apiParam {Number} [top_k=10] 返回的匹配数量，最大50
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {Array} data.matches 匹配结果数组，按相似度降序排列
     */
    public function match_elements()
    {
        User::auth();

        $query = trim(Request::input('query', ''));
        $elements = Request::input('elements', []);
        $topK = min(intval(Request::input('top_k', 10)), 50);

        if (empty($query) || empty($elements)) {
            return Base::retError('参数不能为空');
        }

        // 获取查询向量
        $queryResult = AI::getEmbedding($query);
        if (Base::isError($queryResult)) {
            return $queryResult;
        }
        $queryVector = $queryResult['data'];

        // 计算相似度并排序
        $scored = [];
        foreach ($elements as $el) {
            $name = $el['name'] ?? '';
            if (empty($name)) {
                continue;
            }

            $elResult = AI::getEmbedding($name);
            if (Base::isError($elResult)) {
                continue;
            }

            $similarity = $this->cosineSimilarity($queryVector, $elResult['data']);
            $scored[] = [
                'element' => $el,
                'similarity' => $similarity,
            ];
        }

        // 按相似度降序排序
        usort($scored, fn($a, $b) => $b['similarity'] <=> $a['similarity']);

        return Base::retSuccess('success', [
            'matches' => array_slice($scored, 0, $topK),
        ]);
    }

    /**
     * 计算两个向量的余弦相似度
     */
    private function cosineSimilarity(array $a, array $b): float
    {
        $dotProduct = 0;
        $normA = 0;
        $normB = 0;
        $count = count($a);
        for ($i = 0; $i < $count; $i++) {
            $dotProduct += $a[$i] * $b[$i];
            $normA += $a[$i] * $a[$i];
            $normB += $b[$i] * $b[$i];
        }
        $denominator = sqrt($normA) * sqrt($normB);
        if ($denominator == 0) {
            return 0;
        }
        return $dotProduct / $denominator;
    }

    /**
     * @api {post} api/assistant/log/search 记录帮助知识库检索日志
     *
     * @apiDescription 需要token身份（AI 插件透传用户 token 服务端回调）。记录一次 search_help_docs 检索，用于分析检索质量、反哺 ai-kb 内容迭代
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName log__search
     *
     * @apiParam {String} query          检索query
     * @apiParam {String} [locale]       语种 zh|en
     * @apiParam {String} [source]       来源 chat|invoke
     * @apiParam {String} [context_key]  上下文标识
     * @apiParam {Number} [dialog_id]    对话ID
     * @apiParam {Array}  [source_ids]   命中source id列表
     * @apiParam {Number} [top_score]    最高相似度
     * @apiParam {Number} [result_count] 命中数量
     * @apiParam {Number} [duration_ms]  检索耗时毫秒
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     */
    public function log__search()
    {
        $user = User::auth();

        $query = mb_substr(trim(Request::input('query', '')), 0, 500);
        $locale = trim(Request::input('locale', ''));
        $source = trim(Request::input('source', ''));
        $contextKey = mb_substr(trim(Request::input('context_key', '')), 0, 191);
        $dialogId = intval(Request::input('dialog_id', 0));
        $sourceIds = Request::input('source_ids', []);
        $topScore = floatval(Request::input('top_score', 0));
        $resultCount = intval(Request::input('result_count', 0));
        $durationMs = intval(Request::input('duration_ms', 0));

        if ($query === '') {
            return Base::retError('参数错误');
        }
        if (!in_array($source, ['chat', 'invoke'])) {
            $source = '';
        }
        if (!is_array($sourceIds)) {
            $sourceIds = [];
        }

        $log = AiAssistantSearchLog::createInstance([
            'userid' => $user->userid,
            'dialog_id' => max(0, $dialogId),
            'context_key' => $contextKey,
            'source' => $source,
            'query' => $query,
            'locale' => in_array($locale, ['zh', 'en']) ? $locale : '',
            'source_ids' => Base::array2json(array_slice(array_values($sourceIds), 0, 10)),
            'top_score' => max(0, min(1, $topScore)),
            'result_count' => max(0, $resultCount),
            'duration_ms' => max(0, $durationMs),
            'empty' => $resultCount > 0 ? 0 : 1,
        ]);
        $log->save();

        return Base::retSuccess('success');
    }

    /**
     * @api {post} api/assistant/feedback/save 保存回复反馈
     *
     * @apiDescription 需要token身份。保存用户对一条 AI 回复的 👍/👎 反馈，同一条回复可改票（覆盖更新）；传空 feedback 表示取消反馈（删除记录）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName feedback__save
     *
     * @apiParam {String} session_key   场景分类key
     * @apiParam {String} session_id    前端会话ID
     * @apiParam {Number} local_id      回复条目localId
     * @apiParam {String} feedback      like|dislike，空字符串表示取消反馈
     * @apiParam {String} [prompt]      用户问题
     * @apiParam {String} [answer]      回复摘录
     * @apiParam {Array}  [source_ids]  回复引用的kb source id列表
     * @apiParam {String} [model]       模型名
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.feedback 已保存的反馈值
     */
    public function feedback__save()
    {
        $user = User::auth();

        $sessionKey = mb_substr(trim(Request::input('session_key', 'default')), 0, 100);
        $sessionId = mb_substr(trim(Request::input('session_id', '')), 0, 100);
        $localId = intval(Request::input('local_id', 0));
        $feedback = trim(Request::input('feedback', ''));
        $prompt = mb_substr(trim(Request::input('prompt', '')), 0, 1000);
        $answer = mb_substr(trim(Request::input('answer', '')), 0, 2000);
        $sourceIds = Request::input('source_ids', []);
        $model = mb_substr(trim(Request::input('model', '')), 0, 100);

        if (empty($sessionId) || $localId <= 0) {
            return Base::retError('参数错误');
        }
        if (!in_array($feedback, ['', 'like', 'dislike'])) {
            return Base::retError('反馈类型错误');
        }
        if (!is_array($sourceIds)) {
            $sourceIds = [];
        }

        $exist = AiAssistantFeedback::where('userid', $user->userid)
            ->where('session_key', $sessionKey)
            ->where('session_id', $sessionId)
            ->where('local_id', $localId)
            ->first();

        // 空反馈表示取消：删除已有记录
        if ($feedback === '') {
            $exist?->delete();
            return Base::retSuccess('success', [
                'feedback' => '',
            ]);
        }

        $row = AiAssistantFeedback::createInstance([
            'userid' => $user->userid,
            'session_key' => $sessionKey,
            'session_id' => $sessionId,
            'local_id' => $localId,
            'feedback' => $feedback,
            'prompt' => $prompt,
            'answer' => $answer,
            'answer_digest' => md5($answer),
            'source_ids' => Base::array2json(array_slice(array_values($sourceIds), 0, 10)),
            'model' => $model,
        ], $exist?->id);
        $row->save();

        return Base::retSuccess('success', [
            'feedback' => $feedback,
        ]);
    }

    /**
     * @api {post} api/assistant/operation/dispatch 派发页面操作
     *
     * @apiDescription 需要token身份。通过用户常驻 WebSocket（/ws）向其浏览器派发一次页面操作（获取页面上下文 / 执行动作 / 操作元素），由前端 AI 助手执行后经 operationResult 回传，结果写入缓存供 operation/result 轮询取走。复用主程序 /ws，无需为页面操作另开 WebSocket。
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName operation__dispatch
     *
     * @apiParam {Number} fd        目标会话 fd（须为当前用户在线的 WebSocket 连接）
     * @apiParam {String} action    操作类型，如 get_page_context|execute_action|execute_element_action
     * @apiParam {Object} [payload] 操作参数
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.requestId 本次操作的请求ID，用于轮询 operation/result
     */
    public function operation__dispatch()
    {
        $user = User::auth();

        $fd = intval(Base::headerOrInput('fd'));
        $action = trim(Request::input('action', ''));
        $payload = Request::input('payload', []);

        if ($fd <= 0 || $action === '') {
            return Base::retError('参数错误');
        }
        if (!is_array($payload)) {
            $payload = [];
        }

        // fd 归属校验：在表即在线，归属即本人
        $ownerId = WebSocket::whereFd($fd)->value('userid');
        if (intval($ownerId) !== intval($user->userid)) {
            return Base::retError('会话不存在或无权限');
        }

        $requestId = Str::random(24);

        // 精确推送到该 fd，不补发离线消息
        PushTask::push([
            'fd' => $fd,
            'msg' => [
                'type' => 'operation',
                'data' => [
                    'requestId' => $requestId,
                    'action' => $action,
                    'payload' => $payload,
                ],
            ],
        ], false);

        return Base::retSuccess('success', [
            'requestId' => $requestId,
        ]);
    }

    /**
     * @api {get} api/assistant/operation/result 取页面操作结果
     *
     * @apiDescription 需要token身份。轮询取走 operation/dispatch 派发的一次页面操作结果（取走即删）；未回传时返回 status=pending。
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName operation__result
     *
     * @apiParam {String} request_id 操作请求ID
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     * @apiSuccess {String} data.status ready|pending
     */
    public function operation__result()
    {
        $user = User::auth();

        $requestId = trim(Base::headerOrInput('request_id'));
        if ($requestId === '') {
            return Base::retError('参数错误');
        }

        $row = Cache::get("ai_op_result:{$requestId}");
        if (!is_array($row)) {
            return Base::retSuccess('success', ['status' => 'pending']);
        }
        // 命中后校验归属再取走，避免越权读取他人结果
        if (intval($row['userid']) !== intval($user->userid)) {
            return Base::retError('无权限');
        }
        Cache::forget("ai_op_result:{$requestId}");

        return Base::retSuccess('success', [
            'status' => 'ready',
            'success' => !empty($row['success']),
            'result' => $row['result'] ?? null,
            'error' => $row['error'] ?? null,
        ]);
    }

    /**
     * 获取会话列表
     */
    public function session__list()
    {
        $user = User::auth();
        $sessionKey = trim(Request::input('session_key', 'default'));

        $sessions = AiAssistantSession::where('userid', $user->userid)
            ->where('session_key', $sessionKey)
            ->orderByDesc('updated_at')
            ->limit(20) // 与前端 maxSessionsPerKey 保持一致，避免全量返回拖慢打开
            ->get();

        $list = [];
        foreach ($sessions as $session) {
            $data = Base::json2array($session->data);
            $images = Base::json2array($session->images);
            foreach ($images as $imageId => $path) {
                $images[$imageId] = Base::fillUrl($path);
            }
            $list[] = [
                'id' => $session->session_id,
                'title' => $session->title,
                'responses' => $data,
                'images' => $images,
                'sceneKey' => $session->scene_key,
                'createdAt' => $session->created_at ? $session->created_at->getTimestampMs() : 0,
                'updatedAt' => $session->updated_at ? $session->updated_at->getTimestampMs() : 0,
            ];
        }

        return Base::retSuccess('success', $list);
    }

    /**
     * 保存会话
     */
    public function session__save()
    {
        $user = User::auth();
        $sessionKey = trim(Request::input('session_key', 'default'));
        $sessionId = trim(Request::input('session_id', ''));
        $sceneKey = trim(Request::input('scene_key', ''));
        $title = trim(Request::input('title', ''));
        $data = Request::input('data', []);
        $newImages = Request::input('new_images', []);

        if (empty($sessionId)) {
            return Base::retError('session_id 不能为空');
        }

        $newImageUrls = [];
        if (is_array($newImages)) {
            $path = 'uploads/assistant/' . date('Ym') . '/' . $user->userid . '/';
            foreach ($newImages as $img) {
                $imageId = $img['imageId'] ?? '';
                $dataUrl = $img['dataUrl'] ?? '';
                if (empty($imageId) || empty($dataUrl)) {
                    continue;
                }
                $result = Base::image64save([
                    'image64' => $dataUrl,
                    'path' => $path,
                    'autoThumb' => false,
                ]);
                if (Base::isSuccess($result)) {
                    $newImageUrls[$imageId] = $result['data']['path'];
                }
            }
        }

        $session = AiAssistantSession::where('userid', $user->userid)
            ->where('session_key', $sessionKey)
            ->where('session_id', $sessionId)
            ->first();

        $imageMap = $newImageUrls;
        if ($session) {
            $existingImages = Base::json2array($session->images);
            $imageMap = array_merge($existingImages, $newImageUrls);
        }

        $session = AiAssistantSession::createInstance([
            'userid' => $user->userid,
            'session_key' => $sessionKey,
            'session_id' => $sessionId,
            'scene_key' => $sceneKey,
            'title' => mb_substr($title, 0, 255),
            'data' => Base::array2json(is_array($data) ? $data : []),
            'images' => Base::array2json($imageMap),
        ], $session?->id);
        $session->save();

        // 每个场景最多保留 200 条会话，超出的按更新时间清理（含图片）
        $staleSessions = AiAssistantSession::where('userid', $user->userid)
            ->where('session_key', $sessionKey)
            ->orderByDesc('updated_at')
            ->orderByDesc('id')
            ->skip(200)
            ->take(100)
            ->get();
        foreach ($staleSessions as $stale) {
            $this->deleteSessionImages($stale);
            $stale->delete();
        }

        // 仅返回本次新增的图片URL
        $urls = [];
        foreach ($newImageUrls as $imageId => $path) {
            $urls[$imageId] = Base::fillUrl($path);
        }

        return Base::retSuccess('success', [
            'image_urls' => $urls,
        ]);
    }

    /**
     * 删除会话
     */
    public function session__delete()
    {
        $user = User::auth();
        $sessionKey = trim(Request::input('session_key', 'default'));
        $sessionId = trim(Request::input('session_id', ''));
        $clearAll = Request::input('clear_all', false);

        $query = AiAssistantSession::where('userid', $user->userid)
            ->where('session_key', $sessionKey);

        if ($clearAll) {
            $sessions = $query->get();
            foreach ($sessions as $session) {
                $this->deleteSessionImages($session);
            }
            $query->delete();
        } else {
            if (empty($sessionId)) {
                return Base::retError('session_id 不能为空');
            }
            $session = $query->where('session_id', $sessionId)->first();
            if ($session) {
                $this->deleteSessionImages($session);
                $session->delete();
            }
        }

        return Base::retSuccess('success');
    }

    private function deleteSessionImages(AiAssistantSession $session)
    {
        $images = Base::json2array($session->images);
        foreach ($images as $path) {
            $fullPath = public_path($path);
            if (file_exists($fullPath)) {
                @unlink($fullPath);
            }
        }
    }

    // ------------------------------------------------------------------
    // DooTask Agent（会话持久化在服务端，运行在 AI 插件 /runs）
    // ------------------------------------------------------------------

    /**
     * @api {get} api/assistant/chat/open 打开浮窗
     *
     * @apiDescription 需要token身份。浮窗的对话就是和 AI 助手私聊里的分段：返回 2 小时内有活动的最近分段，没有时 session 为 null（首次发送时新建）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName chat__open
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    {dialog_id, session, messages, has_more, run}
     */
    public function chat__open()
    {
        $user = User::auth();
        return Base::retSuccess('success', AssistantChat::open($user));
    }

    /**
     * @api {get} api/assistant/chat/sessions 浮窗历史（私聊分段）
     *
     * @apiDescription 需要token身份，按最近活动倒序，带各分段的未读数；没说过话的空分段不列
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName chat__sessions
     *
     * @apiParam {String} [keyword]   标题关键词
     * @apiParam {Number} [page]      当前页，默认:1
     * @apiParam {Number} [pagesize]  每页显示数量，默认:30，最大:100
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    分页数据，data.data 为 [{id, title, last_at, created_at, unread}]
     */
    public function chat__sessions()
    {
        $user = User::auth();
        return Base::retSuccess('success', AssistantChat::sessions($user, trim(Request::input('keyword', ''))));
    }

    /**
     * @api {get} api/assistant/chat/messages 分段消息
     *
     * @apiDescription 需要token身份，按时间正序返回；传 before_id 向前翻页
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName chat__messages
     *
     * @apiParam {Number} session_id   分段ID
     * @apiParam {Number} [before_id]  取该消息之前的记录
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    {dialog_id, session, messages, has_more, run}（run 为生成中的事件流订阅信息，可能为 null）
     */
    public function chat__messages()
    {
        $user = User::auth();
        return Base::retSuccess('success', AssistantChat::messages($user, intval(Request::input('session_id')), intval(Request::input('before_id'))));
    }

    /**
     * @api {post} api/assistant/chat/read 分段已读
     *
     * @apiDescription 需要token身份。浮窗看过分段后调用，分段里的回复记为已读，各端未读同步
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName chat__read
     *
     * @apiParam {Number} session_id  分段ID
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     */
    public function chat__read()
    {
        $user = User::auth();
        AssistantChat::read($user, intval(Request::input('session_id')));
        return Base::retSuccess('success');
    }

    /**
     * @api {post} api/assistant/chat/send 浮窗发问
     *
     * @apiDescription 需要token身份。消息发进和 AI 助手的私聊（指定分段），由 AI 助手回复；返回回复的事件流订阅地址，结果同时写进私聊消息并通过 WebSocket 推送（type=aiAssistant, action=chat）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName chat__send
     *
     * @apiParam {Number} [session_id]    分段ID（0 或不传表示新建分段）
     * @apiParam {String} [text]          文本
     * @apiParam {Array} [images]         图片 path 列表（来自 upload）
     * @apiParam {Object} [page_context]  页面上下文引用 {items: [{type, id, title}]}
     * @apiParam {String} [locale]        语种
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    {session, user_message, message, run: {id, stream_token, events_url} | null}
     */
    public function chat__send()
    {
        $user = User::auth();
        $user->checkChatInformation();
        $params = Request::only(['session_id', 'text', 'images', 'page_context', 'locale']);
        $params['fd'] = Base::headerOrInput('fd');
        $params['locale'] = ($params['locale'] ?? '') ?: Base::headerOrInput('language');
        return Base::retSuccess('success', AssistantChat::send($user, $params));
    }

    /**
     * @api {post} api/assistant/chat/regenerate 重新生成 / 编辑问题
     *
     * @apiDescription 需要token身份，只能作用于分段的最后一轮，仅发起人；传 text 表示先修改问题文本（图片保留）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName chat__regenerate
     *
     * @apiParam {Number} msg_id    回复消息ID
     * @apiParam {String} [text]    新的问题文本
     * @apiParam {String} [locale]  语种
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    同 chat/send
     */
    public function chat__regenerate()
    {
        $user = User::auth();
        $user->checkChatInformation();
        $text = Request::has('text') ? (string)Request::input('text') : null;
        $params = [
            'fd' => Base::headerOrInput('fd'),
            'locale' => trim(Request::input('locale', '')) ?: Base::headerOrInput('language'),
        ];
        return Base::retSuccess('success', AssistantChat::regenerate($user, intval(Request::input('msg_id')), $text, $params));
    }

    /**
     * @api {post} api/assistant/chat/delete 删除分段
     *
     * @apiDescription 需要token身份。分段里的消息在私聊里一起删除，生成中的回复一并停止；不传 session_id 且 all=1 时删除全部分段
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName chat__delete
     *
     * @apiParam {Number} [session_id]  分段ID
     * @apiParam {Number} [all]         1 表示全部删除
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     */
    public function chat__delete()
    {
        $user = User::auth();
        $sessionId = intval(Request::input('session_id'));
        if ($sessionId <= 0 && intval(Request::input('all')) !== 1) {
            return Base::retError('参数错误');
        }
        AssistantChat::delete($user, $sessionId);
        return Base::retSuccess('删除成功');
    }

    /**
     * @api {post} api/assistant/chat/fork AI 搜索转为浮窗对话
     *
     * @apiDescription 需要token身份。把全局搜索里的 AI 搜索复制成和 AI 助手私聊里的新分段，用于在浮窗里继续追问；原记录不变
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName chat__fork
     *
     * @apiParam {Number} conversation_id  AI 搜索的会话ID
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    新分段 {id, title, last_at, created_at, unread}
     */
    public function chat__fork()
    {
        $user = User::auth();
        return Base::retSuccess('success', AssistantChat::fork($user, intval(Request::input('conversation_id'))));
    }

    /**
     * @api {get} api/assistant/conversation/open 打开嵌入式会话
     *
     * @apiDescription 需要token身份。同一对象（scope + scope_ref）的生成会话；没有时 data.conversation 为 null（首次发送时创建）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName conversation__open
     *
     * @apiParam {String} scope        嵌入式用途：message|task|project|report-edit|report-analysis|search
     * @apiParam {String} [scope_ref]  嵌入式归属对象ID
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    {conversation, messages, run}
     */
    public function conversation__open()
    {
        $user = User::auth();
        $conversation = AgentService::currentConversation(
            (int)$user->userid,
            trim(Request::input('scope', '')),
            mb_substr(trim(Request::input('scope_ref', '')), 0, 100)
        );
        if (!$conversation) {
            return Base::retSuccess('success', ['conversation' => null, 'messages' => [], 'run' => null]);
        }
        return Base::retSuccess('success', $this->conversationData($conversation, 0));
    }

    /**
     * @api {get} api/assistant/conversation/messages 嵌入式会话消息
     *
     * @apiDescription 需要token身份，按时间正序返回；传 before_id 向前翻页
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName conversation__messages
     *
     * @apiParam {Number} conversation_id  会话ID
     * @apiParam {Number} [before_id]      取该消息之前的记录
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    {conversation, messages, has_more, run}（run 为生成中的事件流订阅信息，可能为 null）
     */
    public function conversation__messages()
    {
        $user = User::auth();
        $conversation = AgentService::ownConversation((int)$user->userid, intval(Request::input('conversation_id')));
        return Base::retSuccess('success', $this->conversationData($conversation, intval(Request::input('before_id'))));
    }

    private function conversationData(AiConversation $conversation, int $beforeId): array
    {
        $run = null;
        if ($beforeId === 0) {
            AgentService::reconcileConversation($conversation);
            $active = AiMessage::whereConversationId($conversation->id)->whereRole('assistant')
                ->whereIn('status', AiMessage::ACTIVE)->orderByDesc('id')->first();
            if ($active && $active->run_id) {
                try {
                    $run = AgentService::streamOf($active->run_id);
                } catch (\Throwable) {
                    $run = null;
                }
            }
        }
        $query = AiMessage::whereConversationId($conversation->id);
        if ($beforeId > 0) {
            $query->where('id', '<', $beforeId);
        }
        $rows = $query->orderByDesc('id')->take(51)->get();
        $hasMore = $rows->count() > 50;
        $messages = $rows->take(50)->reverse()->values()->map(fn(AiMessage $item) => $item->toClient());
        return [
            'conversation' => $conversation->toClient(),
            'messages' => $messages,
            'has_more' => $hasMore,
            'run' => $run,
        ];
    }

    /**
     * @api {post} api/assistant/upload 上传对话图片
     *
     * @apiDescription 需要token身份，发送前先上传，send 时传返回的 path
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName upload
     *
     * @apiParam {String} image64  图片 dataUrl（png/jpg/webp/gif）
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    {path, url}
     */
    public function upload()
    {
        $user = User::auth();
        return Base::retSuccess('success', AgentService::upload((int)$user->userid, (string)Request::input('image64', '')));
    }

    /**
     * @api {post} api/assistant/send 嵌入式生成发送
     *
     * @apiDescription 需要token身份。嵌入式生成（写消息、写汇报、AI 搜索等）用；浮窗对话用 chat/send。创建 Run 后返回事件流订阅地址，前端直连 events_url 接收 AG-UI 事件；结果同时由插件回调落库并通过 WebSocket 推送（type=aiAssistant）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName send
     *
     * @apiParam {Number} [conversation_id]  会话ID（0 或不传表示新建）
     * @apiParam {String} [scope]            新建嵌入式会话的用途
     * @apiParam {String} [scope_ref]        新建嵌入式会话的归属对象ID
     * @apiParam {String} model_type         模型类型
     * @apiParam {String} model_name         模型名称
     * @apiParam {String} [text]             文本
     * @apiParam {Array} [images]            图片 path 列表（来自 upload）
     * @apiParam {Object} [page_context]     页面上下文引用
     * @apiParam {String} [system]           嵌入式场景指令
     * @apiParam {String} [locale]           语种
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    {conversation, user_message, message, run: {id, stream_token, events_url}}
     */
    public function send()
    {
        $user = User::auth();
        $user->checkChatInformation();
        $params = Request::only(['conversation_id', 'scope', 'scope_ref', 'model_type', 'model_name', 'text', 'images', 'page_context', 'system', 'locale']);
        $params['fd'] = Base::headerOrInput('fd');
        $params['locale'] = ($params['locale'] ?? '') ?: Base::headerOrInput('language');
        return Base::retSuccess('success', AgentService::send($user, $params));
    }

    /**
     * @api {post} api/assistant/regenerate 嵌入式重新生成 / 编辑问题
     *
     * @apiDescription 需要token身份，嵌入式生成用（浮窗对话用 chat/regenerate）。该问题之后的消息会被删除；传 text 表示修改问题文本
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName regenerate
     *
     * @apiParam {Number} message_id  问题或回复消息ID
     * @apiParam {String} model_type  模型类型
     * @apiParam {String} model_name  模型名称
     * @apiParam {String} [text]      新的问题文本
     * @apiParam {String} [system]    嵌入式场景指令
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    同 send
     */
    public function regenerate()
    {
        $user = User::auth();
        $user->checkChatInformation();
        $params = Request::only(['model_type', 'model_name', 'text', 'system', 'locale']);
        $params['fd'] = Base::headerOrInput('fd');
        $params['locale'] = ($params['locale'] ?? '') ?: Base::headerOrInput('language');
        return Base::retSuccess('success', AgentService::regenerate($user, intval(Request::input('message_id')), $params));
    }

    /**
     * @api {post} api/assistant/cancel 停止生成
     *
     * @apiDescription 需要token身份。message_id 为嵌入式生成的回复；dialog_msg_id 为 AI 员工的回复（含浮窗，仅发起人）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName cancel
     *
     * @apiParam {Number} [message_id]     嵌入式生成的回复ID
     * @apiParam {Number} [dialog_msg_id]  AI 员工的回复ID（含浮窗）
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function cancel()
    {
        $user = User::auth();
        AgentService::cancel($this->runIdOf((int)$user->userid));
        return Base::retSuccess('已停止');
    }

    /**
     * @api {post} api/assistant/resume 确认或拒绝操作
     *
     * @apiDescription 需要token身份。AI 执行危险操作前会暂停等待确认；message_id 为嵌入式生成的回复，dialog_msg_id 为 AI 员工的回复（含浮窗，仅发起人）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName resume
     *
     * @apiParam {Number} [message_id]     嵌入式生成的回复ID
     * @apiParam {Number} [dialog_msg_id]  AI 员工的回复ID（含浮窗）
     * @apiParam {String} confirm_id       确认卡ID
     * @apiParam {Number} approved         1 确认、0 拒绝
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function resume()
    {
        $user = User::auth();
        $runId = $this->runIdOf((int)$user->userid);
        $data = AgentService::resume($runId, trim(Request::input('confirm_id', '')), intval(Request::input('approved')) === 1, (int)$user->userid);
        return Base::retSuccess('success', $data);
    }

    /**
     * @api {get} api/assistant/run/stream 重新订阅事件流
     *
     * @apiDescription 需要token身份。用于 AI 员工回复（对话成员可看，含浮窗）或嵌入式生成在刷新后继续接收；已结束返回 null（回复还没落库时顺带对账）
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName run__stream
     *
     * @apiParam {Number} [message_id]     嵌入式生成的回复ID
     * @apiParam {Number} [dialog_msg_id]  AI 员工的回复ID（含浮窗）
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    {id, stream_token, events_url} 或 null
     */
    public function run__stream()
    {
        $user = User::auth();
        $dialogMsgId = intval(Request::input('dialog_msg_id'));
        if ($dialogMsgId <= 0) {
            $runId = AgentService::ownMessage((int)$user->userid, intval(Request::input('message_id')))->run_id;
            return Base::retSuccess('success', AgentService::streamOf($runId));
        }
        $stream = AgentService::streamOf(AgentService::botRunForMember($dialogMsgId));
        if (!$stream && $msg = WebSocketDialogMsg::find($dialogMsgId)) {
            AgentService::reconcileBotMsg($msg);
        }
        return Base::retSuccess('success', $stream);
    }

    private function runIdOf(int $userid): string
    {
        $dialogMsgId = intval(Request::input('dialog_msg_id'));
        if ($dialogMsgId > 0) {
            return AgentService::botRunOf($userid, $dialogMsgId);
        }
        return AgentService::ownMessage($userid, intval(Request::input('message_id')))->run_id;
    }

    /**
     * @api {post} api/assistant/run/callback Run 结果回调（AI 插件调用）
     *
     * @apiDescription 插件密钥鉴权（Authorization: Bearer），非用户接口
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName run__callback
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function run__callback()
    {
        if (!AgentClient::verify((string)Request::header('Authorization', ''))) {
            return Base::retError('鉴权失败');
        }
        AgentService::callback(Request::all());
        return Base::retSuccess('success');
    }

    /**
     * @api {post} api/assistant/message/feedback 回复反馈
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName message__feedback
     *
     * @apiParam {Number} [message_id]     嵌入式生成的回复ID
     * @apiParam {Number} [dialog_msg_id]  AI 员工的回复ID（含浮窗，仅发起人；项目职责的消息项目成员都能操作）
     * @apiParam {String} feedback         like | dislike | 空（取消）
     * @apiParam {String} [reason]         不满意原因
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    消息
     */
    public function message__feedback()
    {
        $user = User::auth();
        $dialogMsgId = intval(Request::input('dialog_msg_id'));
        if ($dialogMsgId > 0) {
            return Base::retSuccess('success', AssistantChat::feedback(
                $user,
                $dialogMsgId,
                trim(Request::input('feedback', '')),
                trim(Request::input('reason', ''))
            ));
        }
        $message = AgentService::feedback(
            (int)$user->userid,
            intval(Request::input('message_id')),
            trim(Request::input('feedback', '')),
            trim(Request::input('reason', ''))
        );
        return Base::retSuccess('success', $message->toClient());
    }

    /**
     * @api {post} api/assistant/card/action 记录结果卡片动作
     *
     * @apiDescription 需要token身份。卡片按钮的业务动作（如建任务）由客户端直接调用对应接口，完成后用本接口把结果写回卡片，刷新和其他终端看到的状态一致；AI 员工的回复仅发起人可操作
     * @apiVersion 1.0.0
     * @apiGroup assistant
     * @apiName card__action
     *
     * @apiParam {Number} [message_id]     嵌入式生成的回复ID
     * @apiParam {Number} [dialog_msg_id]  AI 员工的回复ID（含浮窗，仅发起人）
     * @apiParam {String} card_id          卡片ID
     * @apiParam {String} action           batch_create（批量预览卡已创建）| report_submit（汇报草稿已提交）| routine_create（定时事项已创建）| followup_remind（跟进卡已提醒）| followup_delay（跟进卡已延期）| followup_ignore（跟进卡不用管）| risk_remind（风险卡已提醒 / 已问）| risk_delay（风险卡已延期）| risk_claim（风险卡已认领）| memory_forget（已记住卡已删除记忆）| dismiss（取消）
     * @apiParam {Array} [created]         batch_create 时：[{index, task_id}]
     * @apiParam {Number} [report_id]      report_submit 时：提交的汇报ID
     * @apiParam {Number} [trigger_id]     routine_create 时：建好的自定义项ID
     * @apiParam {Number} [msg_id]         followup_remind、risk_remind 时：发在任务讨论区的消息ID
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    更新后的卡片
     */
    public function card__action()
    {
        $user = User::auth();
        $card = CardService::action(
            (int)$user->userid,
            intval(Request::input('message_id')),
            intval(Request::input('dialog_msg_id')),
            trim(Request::input('card_id', '')),
            trim(Request::input('action', '')),
            Request::only(['created', 'report_id', 'trigger_id', 'msg_id', 'version_id', 'applied_mode'])
        );
        return Base::retSuccess('success', $card);
    }
}
