<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\AbstractModel;
use App\Models\Report;
use App\Models\ReportAnalysis;
use App\Models\ReportLink;
use App\Models\ReportReceive;
use App\Models\User;
use App\Models\UserDepartmentMember;
use App\Models\WebSocketDialogMsg;
use App\Module\Base;
use App\Module\MsgTool;
use App\Module\ReportTemplate;
use App\Tasks\PushTask;
use Carbon\Carbon;
use Hhxsv5\LaravelS\Swoole\Task\Task;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Validation\Rule;
use Request;
use Illuminate\Support\Facades\Validator;

/**
 * @apiDefine report
 *
 * 汇报
 */
class ReportController extends AbstractController
{
    /**
     * @api {get} api/report/my 我发送的汇报
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName my
     *
     * @apiParam {Object} [keys]             搜索条件
     * - keys.key: 关键词
     * - keys.type: 汇报类型，weekly:周报，daily:日报
     * - keys.created_at: 汇报时间
     * @apiParam {Number} [page]        当前页，默认:1
     * @apiParam {Number} [pagesize]    每页显示数量，默认:20，最大:50
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function my(): array
    {
        $user = User::auth();
        //
        $builder = Report::with(['receivesUser'])
            ->select(Report::LIST_FIELDS)
            ->whereUserid($user->userid);
        $keys = Request::input('keys');
        if (is_array($keys)) {
            if ($keys['key']) {
                if (str_contains($keys['key'], '@')) {
                    $builder->whereHas('sendUser', function ($q2) use ($keys) {
                        $q2->where("users.email", "LIKE", "%{$keys['key']}%");
                    });
                } elseif (Base::isNumber($keys['key'])) {
                    $builder->where(function ($query) use ($keys) {
                        $query->where("id", intval($keys['key']))
                            ->orWhere("title", "LIKE", "%{$keys['key']}%");
                    });
                } else {
                    $builder->where("title", "LIKE", "%{$keys['key']}%");
                }
            }
            if (in_array($keys['type'], [Report::WEEKLY, Report::DAILY])) {
                $builder->whereType($keys['type']);
            }
            if (is_array($keys['created_at'])) {
                if ($keys['created_at'][0] > 0) $builder->where('created_at', '>=', Base::newCarbon($keys['created_at'][0])->startOfDay());
                if ($keys['created_at'][1] > 0) $builder->where('created_at', '<=', Base::newCarbon($keys['created_at'][1])->endOfDay());
            }
        }
        $list = $builder->orderByDesc('created_at')->paginate(Base::getPaginate(50, 20));
        return Base::retSuccess('success', $list);
    }

    /**
     * @api {get} api/report/receive 我接收的汇报
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName receive
     *
     * @apiParam {Object} [keys]             搜索条件
     * - keys.key: 关键词
     * - keys.department_id: 部门ID
     * - keys.type: 汇报类型，weekly:周报，daily:日报
     * - keys.status: 状态，unread:未读，read:已读
     * - keys.created_at: 汇报时间
     * @apiParam {Number} [page]        当前页，默认:1
     * @apiParam {Number} [pagesize]    每页显示数量，默认:20，最大:50
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function receive(): array
    {
        $user = User::auth();
        $builder = Report::with(['receivesUser'])
            ->select(Report::LIST_FIELDS);
        $builder->whereHas("receivesUser", function ($query) use ($user) {
            $query->where("report_receives.userid", $user->userid);
        });
        $keys = Request::input('keys');
        if (is_array($keys)) {
            if ($keys['key']) {
                if (str_contains($keys['key'], '@')) {
                    $builder->whereHas('sendUser', function ($q2) use ($keys) {
                        $q2->where("users.email", "LIKE", "%{$keys['key']}%");
                    });
                } elseif (Base::isNumber($keys['key'])) {
                    $builder->where(function ($query) use ($keys) {
                        $query->where("userid", intval($keys['key']))
                            ->orWhere("id", intval($keys['key']))
                            ->orWhere("title", "LIKE", "%{$keys['key']}%");
                    });
                } else {
                    $builder->where("title", "LIKE", "%{$keys['key']}%");
                }
            }
            if ($keys['department_id']) {
                $deptId = intval($keys['department_id']);
                $builder->whereHas('sendUser', function ($query) use ($deptId) {
                    UserDepartmentMember::applyInDepartmentsFilter($query, [$deptId]);
                });
            }
            if (in_array($keys['type'], [Report::WEEKLY, Report::DAILY])) {
                $builder->whereType($keys['type']);
            }
            if (in_array($keys['status'], ['unread', 'read'])) {
                $builder->whereHas("receivesUser", function ($query) use ($user, $keys) {
                    $query->where("report_receives.userid", $user->userid)->where("report_receives.read", $keys['status'] === 'unread' ? 0 : 1);
                });
            }
            if (is_array($keys['created_at'])) {
                if ($keys['created_at'][0] > 0) $builder->where('created_at', '>=', Base::newCarbon($keys['created_at'][0])->startOfDay());
                if ($keys['created_at'][1] > 0) $builder->where('created_at', '<=', Base::newCarbon($keys['created_at'][1])->endOfDay());
            }
        }
        $list = $builder->orderByDesc('created_at')->paginate(Base::getPaginate(50, 20));
        if ($list->items()) {
            foreach ($list->items() as $item) {
                $item->receive_at = ReportReceive::query()->whereRid($item["id"])->whereUserid($user->userid)->value("receive_at");
            }
        }
        return Base::retSuccess('success', $list);
    }

    /**
     * @api {get} api/report/store 保存并发送工作汇报
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName store
     *
     * @apiParam {Number} id            汇报ID，0为新建
     * @apiParam {String} [sign]        唯一签名，通过[api/report/template]接口返回
     * @apiParam {String} title         汇报标题
     * @apiParam {Array}  type          汇报类型，weekly:周报，daily:日报
     * @apiParam {Number} content       内容
     * @apiParam {Number} [receive]     汇报对象
     * @apiParam {Number} offset        时间偏移量
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function store(): array
    {
        $user = User::auth();
        //
        $input = [
            "id" => Request::input("id", 0),
            "sign" => Request::input("sign"),
            "title" => Request::input("title"),
            "type" => Request::input("type"),
            "content" => Request::input("content"),
            "receive" => Request::input("receive"),
            "receive_content" => [],
            // 以当前日期为基础的周期偏移量。例如选择了上一周那么就是 -1，上一天同理。
            "offset" => Request::input("offset", 0),
        ];
        $validator = Validator::make($input, [
            'id' => 'numeric',
            'title' => 'required',
            'type' => ['required', Rule::in([Report::WEEKLY, Report::DAILY])],
            'content' => 'required',
            'offset' => ['numeric', 'max:0'],
        ], [
            'id.numeric' => 'ID只能是数字',
            'title.required' => '请填写标题',
            'type.required' => '请选择汇报类型',
            'type.in' => '汇报类型错误',
            'content.required' => '请填写汇报内容',
            'offset.numeric' => '工作汇报周期格式错误，只能是数字',
            'offset.max' => '只能提交当天/本周或者之前的的工作汇报',
        ]);
        if ($validator->fails())
            return Base::retError($validator->errors()->first());

        // 接收人
        if (is_array($input["receive"])) {
            // 先清洗为整数列表（过滤嵌套数组/非数字项，防止 array_diff 触发 Warning/500），再剔除当前登录人
            $receives = Base::arrayRetainInt($input["receive"], true);
            $input["receive"] = array_values(array_unique(array_diff($receives, [intval($user->userid)])));

            if (!empty($input["receive"])) {
                // 查询用户是否存在
                if (count($input["receive"]) !== User::whereIn("userid", $input["receive"])->count())
                    return Base::retError("用户不存在");

                foreach ($input["receive"] as $userid) {
                    $input["receive_content"][] = [
                        "receive_at" => Carbon::now()->toDateTimeString(),
                        "userid" => intval($userid),
                        "read" => 0,
                    ];
                }
            }
        }

        // 在事务中运行
        return AbstractModel::transaction(function () use ($input, $user) {
            $id = intval($input["id"]);
            if ($id !== 0) {
                // 编辑
                $report = Report::getOne($id);
                if (intval($report->userid) !== intval($user->userid)) {
                    throw new ApiException("无权修改该工作汇报");
                }
                $report->updateInstance([
                    "title" => $input["title"],
                    "type" => $input["type"],
                ]);
            } else {
                // 兼容跨日/跨周 AI 汇报草稿卡：仅当客户端 sign 为纯数字、以当前 userid 开头且周期后缀合法时采用，否则由服务端生成，防止伪造他人 sign
                $rawSign = is_scalar($input["sign"]) ? trim((string)$input["sign"]) : "";
                $userPrefix = (string)$user->userid;
                $suffixPattern = $input["type"] === Report::DAILY
                    ? '/^(?:19|20|21)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/'
                    : '/^(?:19|20|21)\d{2}(?:[1-9]|0[1-9]|[1-4]\d|5[0-3])$/';
                if (
                    $rawSign !== ""
                    && ctype_digit($rawSign)
                    && str_starts_with($rawSign, $userPrefix)
                    && preg_match($suffixPattern, substr($rawSign, strlen($userPrefix))) === 1
                ) {
                    $sign = $rawSign;
                } else {
                    $sign = Report::generateSign($input["type"], intval($input["offset"]), null, $user);
                }
                // 检查唯一标识是否存在
                if (Report::query()->whereUserid($user->userid)->whereSign($sign)->whereType($input["type"])->count() > 0) {
                    throw new ApiException("请勿重复提交工作汇报");
                }
                $report = Report::createInstance([
                    "sign" => $sign,
                    "title" => $input["title"],
                    "type" => $input["type"],
                    "userid" => $user->userid,
                ]);
            }
            $report->save();

            // 保存内容
            $content = $input["content"];
            preg_match_all("/<img\s+src=\"data:image\/(png|jpg|jpeg|webp);base64,(.*?)\"/s", $content, $matchs);
            foreach ($matchs[2] as $key => $text) {
                $tmpPath = "uploads/report/" . Carbon::parse($report->created_at)->format("Ym") . "/" . $report->id . "/attached/";
                Base::makeDir(public_path($tmpPath));
                $tmpPath .= md5($text) . "." . $matchs[1][$key];
                if (Base::saveContentImage(public_path($tmpPath), base64_decode($text))) {
                    $paramet = getimagesize(public_path($tmpPath));
                    $content = str_replace($matchs[0][$key], '<img src="' . Base::fillUrl($tmpPath) . '" original-width="' . $paramet[0] . '" original-height="' . $paramet[1] . '"', $content);
                }
            }
            $report->content = htmlspecialchars($content);
            $report->save();

            // 删除关联
            $report->Receives()->delete();
            if ($input["receive_content"]) {
                // 保存接收人
                $report->Receives()->createMany($input["receive_content"]);
            }

            // 推送消息
            $userids = [];
            foreach ($input["receive_content"] as $item) {
                $userids[] = $item['userid'];
            }
            if ($userids) {
                $params = [
                    'ignoreFd' => Request::header('fd'),
                    'userid' => $userids,
                    'msg' => [
                        'type' => 'report',
                        'action' => 'unreadUpdate',
                    ]
                ];
                Task::deliver(new PushTask($params, false));
            }
            //
            return Base::retSuccess('保存成功', $report);
        });
    }

    /**
     * @api {get} api/report/template 生成汇报模板
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName template
     *
     * @apiParam {Array}  [type]         汇报类型，weekly:周报，daily:日报
     * @apiParam {Number} [offset]       偏移量
     * @apiParam {String} [date]         时间
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function template(): array
    {
        $date = trim((string)Request::input("date"));
        return Base::retSuccess('success', ReportTemplate::build(
            User::auth(),
            trim((string)Request::input("type")),
            intval(Request::input("offset", 0)),
            $date ? Carbon::parse($date) : null,
            intval(Request::input("id", 0)) > 0
        ));
    }

    /**
     * @api {get} api/report/detail 报告详情
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName detail
     *
     * @apiParam {Number} [id]           报告ID
     * @apiParam {String} [code]         报告分享代码，与ID二选一，优先ID
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function detail(): array
    {
        $user = User::auth();
        //
        $id = intval(trim((string)Request::input("id")));
        $code = trim((string)Request::input("code"));
        //
        if (empty($id) && empty($code)) {
            return Base::retError("缺少ID参数");
        }
        //
        if (!empty($id)) {
            $one = Report::getOne($id);
            if (!$this->userCanAccessReport($one, $user)) {
                return Base::retError("无权访问该工作汇报");
            }
            $one->type_val = $one->getRawOriginal("type");
            // 标记为已读
            if (!empty($one->receivesUser)) {
                foreach ($one->receivesUser as $item) {
                    if (intval($item->userid) === intval($user->userid) && intval($item->pivot->read) === 0) {
                        $one->receivesUser()->updateExistingPivot($user->userid, [
                            "read" => 1,
                        ]);
                    }
                }
            }
        } else {
            $link = ReportLink::whereCode($code)->first();
            if (empty($link)) {
                return Base::retError("报告不存在或已被删除");
            }
            $one = Report::getOne($link->rid);
            $one->report_link = $link;
            $link->increment("num");
        }
        $analysis = ReportAnalysis::query()
            ->whereRid($one->id)
            ->whereUserid($user->userid)
            ->first();
        if ($analysis) {
            $updatedAt = $analysis->updated_at ? $analysis->updated_at->toDateTimeString() : null;
            $one->setAttribute('ai_analysis', [
                'id' => $analysis->id,
                'text' => $analysis->analysis_text,
                'model' => $analysis->model,
                'updated_at' => $updatedAt,
            ]);
        } else {
            $one->setAttribute('ai_analysis', null);
        }

        return Base::retSuccess("success", $one);
    }

    /**
     * @api {post} api/report/analysave 保存工作汇报 AI 分析
     *
     * @apiDescription 需要token身份，仅支持报告提交人或接收人保存分析
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName analysave
     *
     * @apiParam {Number} id            报告ID
     * @apiParam {String} text          分析内容（Markdown）
     * @apiParam {String} [model]       分析使用的模型标识（可选）
     *
     * @apiSuccess {Number} ret         返回状态码（1正确、0错误）
     * @apiSuccess {String} msg         返回信息（错误描述）
     * @apiSuccess {Object} data        返回数据
     * @apiSuccess {Number} data.id     分析记录ID
     * @apiSuccess {String} data.text   分析内容（Markdown）
     * @apiSuccess {String} data.updated_at 最近更新时间
     */
    public function analysave(): array
    {
        $user = User::auth();
        $id = intval(Request::input("id"));
        if ($id <= 0) {
            return Base::retError("缺少ID参数");
        }
        $text = trim((string)Request::input('text', ''));
        if ($text === '') {
            return Base::retError("分析内容不能为空");
        }
        $model = trim((string)Request::input('model', ''));

        $report = Report::getOne($id);
        if (!$this->userCanAccessReport($report, $user)) {
            return Base::retError("无权访问该工作汇报");
        }

        $analysis = ReportAnalysis::query()
            ->whereRid($report->id)
            ->whereUserid($user->userid)
            ->first();

        if (!$analysis) {
            $analysis = ReportAnalysis::fillInstance([
                'rid' => $report->id,
                'userid' => $user->userid,
            ]);
        }

        $viewerRole = $user->profession ?: (is_array($user->identity) && !empty($user->identity) ? implode('/', $user->identity) : null);
        $focusMeta = null;
        $focus = Request::input('focus');
        if (is_array($focus)) {
            $focusMeta = array_filter(array_map('trim', $focus));
        } elseif (is_string($focus) && trim($focus) !== '') {
            $focusMeta = [trim($focus)];
        }

        $meta = array_filter([
            'viewer_role' => $viewerRole,
            'viewer_name' => $user->nickname ?? null,
            'focus' => $focusMeta,
        ], function ($value) {
            if (is_array($value)) {
                return !empty($value);
            }
            return $value !== null && $value !== '';
        });

        $analysis->updateInstance([
            'model' => $model,
            'analysis_text' => $text,
            'meta' => $meta,
        ]);
        $analysis->save();

        $analysis->refresh();

        return Base::retSuccess("success", [
            'id' => $analysis->id,
            'text' => $analysis->analysis_text,
            'model' => $analysis->model,
            'updated_at' => $analysis->updated_at ? $analysis->updated_at->toDateTimeString() : null,
        ]);
    }

    /**
     * @api {get} api/report/mark 标记已读/未读
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName mark
     *
     * @apiParam {Number} id            报告id（组）
     * @apiParam {Number} action        操作
     * - read: 标记已读（默认）
     * - unread: 标记未读
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function mark(): array
    {
        $user = User::auth();
        //
        $id = Request::input('id');
        $action = Request::input('action');
        //
        if (is_array($id)) {
            if (count(Base::arrayRetainInt($id)) > 100) {
                return Base::retError("最多只能操作100条数据");
            }
            $builder = Report::whereIn("id", Base::arrayRetainInt($id));
        } else {
            $builder = Report::whereId(intval($id));
        }
        $builder ->chunkById(100, function ($list) use ($action, $user) {
            /** @var Report $item */
            foreach ($list as $item) {
                $item->receivesUser()->updateExistingPivot($user->userid, [
                    "read" => $action === 'unread' ? 0 : 1,
                ]);
            }
        });
        return Base::retSuccess("操作成功");
    }

    /**
     * @api {get} api/report/share 分享报告到消息
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName share
     *
     * @apiParam {Number} id                报告id（组）
     * @apiParam {Array} dialogids          转发给的对话ID
     * @apiParam {Array} userids            转发给的成员ID
     * @apiParam {String} leave_message     转发留言
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function share()
    {
        $user = User::auth();
        //
        $id = Request::input('id');
        $dialogids = Request::input('dialogids');
        $userids = Request::input('userids');
        $leave_message = Request::input('leave_message');
        //
        if (is_array($id)) {
            if (count(Base::arrayRetainInt($id)) > 20) {
                return Base::retError("最多只能操作20条数据");
            }
            $builder = Report::whereIn("id", Base::arrayRetainInt($id));
        } else {
            $builder = Report::whereId(intval($id));
        }
        $reportMsgs = [];
        $builder ->chunkById(100, function ($list) use (&$reportMsgs, $user) {
            /** @var Report $item */
            foreach ($list as $item) {
                $reportLink = ReportLink::generateLink($item->id, $user->userid);
                $safeTitle = e((string)$item->title);
                $reportMsgs[] = "<a class=\"mention report\" href=\"{{RemoteURL}}single/report/detail/{$reportLink['code']}\" target=\"_blank\">%{$safeTitle}</a>";
            }
        });
        if (empty($reportMsgs)) {
            return Base::retError("报告不存在或已被删除");
        }
        $reportTag = count($reportMsgs) > 1 ? 'li' : 'p';
        $reportAttr = $reportTag === 'li' ? ' data-list="ordered"' : '';
        $reportMsgs = array_map(function ($item) use ($reportAttr, $reportTag) {
            return "<{$reportTag}{$reportAttr}>{$item}</{$reportTag}>";
        }, $reportMsgs);
        if ($reportTag === 'li') {
            array_unshift($reportMsgs, "<ol>");
            $reportMsgs[] = "</ol>";
        }
        $safeLeaveMessage = MsgTool::formatLeaveMessage($leave_message);
        if ($safeLeaveMessage !== '') {
            $reportMsgs[] = $safeLeaveMessage;
        }
        $msgText = implode("", $reportMsgs);
        //
        return WebSocketDialogMsg::sendMsgBatch($user, $userids, $dialogids, $msgText);
    }

    /**
     * @api {get} api/report/last_submitter 获取最后一次提交的接收人
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName last_submitter
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function last_submitter(): array
    {
        $one = Report::getLastOne();
        return Base::retSuccess("success", empty($one["receives"]) ? [] : $one["receives"]);
    }

    /**
     * @api {get} api/report/unread 获取未读
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName unread
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function unread(): array
    {
        $user = User::auth();
        //
        $total = Report::select('reports.id')
            ->join('report_receives', 'report_receives.rid', '=', 'reports.id')
            ->where('report_receives.userid', $user->userid)
            ->where('report_receives.read', 0)
            ->count();
        //
        return Base::retSuccess("success", compact("total"));
    }

    /**
     * @api {get} api/report/read 标记汇报已读，可批量
     *
     * @apiDescription 需要token身份
     * @apiVersion 1.0.0
     * @apiGroup report
     * @apiName read
     *
     * @apiParam {String} [ids]      报告id
     *
     * @apiSuccess {Number} ret     返回状态码（1正确、0错误）
     * @apiSuccess {String} msg     返回信息（错误描述）
     * @apiSuccess {Object} data    返回数据
     */
    public function read(): array
    {
        $user = User::auth();
        $ids = Request::input("ids");
        if (is_string($ids)) {
            $ids = Base::explodeInt($ids);
        } elseif (is_array($ids)) {
            $ids = Base::arrayRetainInt($ids, true);
        } elseif (is_int($ids)) {
            $ids = [$ids];
        } else {
            return Base::retError("请传入正确的工作汇报Id");
        }
        $ids = array_values(array_unique(array_filter($ids, fn($v) => $v > 0)));
        if (empty($ids)) {
            return Base::retError("请传入正确的工作汇报Id");
        }
        if (count($ids) > 100) {
            return Base::retError("最多只能操作100条数据");
        }

        $data = Report::with(["receivesUser" => function (BelongsToMany $query) use ($user) {
            $query->where("report_receives.userid", $user->userid)->where("read", 0);
        }])
            ->whereIn("id", $ids)
            ->where(function ($query) use ($user) {
                $query->where("userid", $user->userid)
                    ->orWhereHas("Receives", function ($q) use ($user) {
                        $q->where("userid", $user->userid);
                    });
            })
            ->get();

        if ($data->isNotEmpty()) {
            foreach ($data as $item) {
                (!empty($item->receivesUser) && $item->receivesUser->isNotEmpty()) && $item->receivesUser()->updateExistingPivot($user->userid, [
                    "read" => 1,
                ]);
            }
        }
        return Base::retSuccess("success", $data);
    }

    /**
     * 判断当前用户是否有权限查看/分析指定工作汇报
     * @param Report $report
     * @param User $user
     * @return bool
     */
    protected function userCanAccessReport(Report $report, User $user): bool
    {
        if (intval($report->userid) === intval($user->userid)) {
            return true;
        }

        return ReportReceive::query()
            ->whereRid($report->id)
            ->whereUserid($user->userid)
            ->exists();
    }
}
