<?php

namespace App\Http\Controllers\Api;

use App\Models\AiEmployee;
use App\Models\AiTrigger;
use App\Models\AiTriggerRun;
use App\Models\User;
use App\Models\WebSocketDialogMsg;
use App\Module\AiEmployee\EmployeeAccess;
use App\Module\AiProactive\Compose;
use App\Module\AiProactive\Routines;
use App\Module\Apps;
use App\Module\AiProactive\Schedule;
use App\Module\Base;
use App\Module\Doo;
use Carbon\Carbon;
use Request;

/**
 * @apiDefine proactive AI 主动消息
 */
class ProactiveController extends AbstractController
{
    private const RUNS_PAGE_SIZE = 20;

    /**
     * @api {get} api/proactive/settings 我的主动消息设置
     * @apiGroup proactive
     *
     * @apiSuccess {Object} data {enabled: 管理员总开关, paused, builtins: [{key, enabled, schedule}], customs: [{id, title, prompt, schedule, enabled}], custom_limit}
     */
    public function settings()
    {
        $user = User::auth();
        return Base::retSuccess('success', Routines::state(intval($user->userid)));
    }

    /**
     * @api {post} api/proactive/toggle 开关
     * @apiGroup proactive
     * @apiParam {String} key 内置项的 key、all（暂停全部，enabled=0 为暂停）或自定义项的 id
     * @apiParam {Number} enabled 1 开 0 关
     */
    public function toggle()
    {
        $user = User::auth();
        $this->assertPost();
        Routines::toggle(intval($user->userid), trim((string)Request::input('key')), (bool)intval(Request::input('enabled')));
        return Base::retSuccess('已保存', Routines::state(intval($user->userid)));
    }

    /**
     * @api {post} api/proactive/custom/save 新建或修改自定义项
     * @apiGroup proactive
     * @apiParam {Number} [id] 修改时传
     * @apiParam {String} [title] 名称，不填取要做的事的开头
     * @apiParam {String} prompt 要做的事，最多 500 字
     * @apiParam {Object} schedule {repeat: daily|workday|weekly, days: [1-7], time: "HH:mm"}
     * @apiParam {Number} [enabled] 1 开 0 关
     *
     * @apiSuccess {Object} data {id, title, prompt, schedule, enabled}
     */
    public function custom__save()
    {
        $user = User::auth();
        $this->assertPost();
        $item = Routines::saveCustom(intval($user->userid), Request::only(['id', 'title', 'prompt', 'schedule', 'enabled']));
        return Base::retSuccess('已保存', $item);
    }

    /**
     * @api {post} api/proactive/custom/delete 删除自定义项
     * @apiGroup proactive
     * @apiParam {Number} id
     */
    public function custom__delete()
    {
        $user = User::auth();
        $this->assertPost();
        Routines::deleteCustom(intval($user->userid), intval(Request::input('id')));
        return Base::retSuccess('删除成功');
    }

    /**
     * @api {get} api/proactive/runs 我的运行记录（最近 30 天）
     * @apiGroup proactive
     * @apiParam {Number} [page] 页码
     *
     * @apiSuccess {Object} data {data: [{id, key, title, slot, status, reason, degraded, msg_id, dialog_id, headline}], next: 是否还有}
     */
    public function runs()
    {
        $user = User::auth();
        $page = max(1, intval(Request::input('page', 1)));
        $rows = AiTriggerRun::whereUserid($user->userid)->whereProjectId(0)
            ->whereNotIn('status', [AiTriggerRun::PENDING])
            ->orderByDesc('slot')->orderByDesc('id')
            ->skip(($page - 1) * self::RUNS_PAGE_SIZE)->take(self::RUNS_PAGE_SIZE + 1)
            ->get();
        $next = $rows->count() > self::RUNS_PAGE_SIZE;
        $rows = $rows->take(self::RUNS_PAGE_SIZE);
        $titles = AiTrigger::whereIn('id', $rows->pluck('trigger_id')->filter())->pluck('title', 'id');
        $dialogs = WebSocketDialogMsg::whereIn('id', $rows->pluck('msg_id')->filter())->pluck('dialog_id', 'id');
        $data = $rows->map(fn(AiTriggerRun $run) => [
            'id' => $run->id,
            'key' => $run->key,
            'title' => (string)($titles[$run->trigger_id] ?? ''),
            'slot' => $run->slot->format('Y-m-d H:i'),
            'status' => $run->status,
            'reason' => $run->reason === '' ? '' : Doo::translate($run->reason),
            'degraded' => (bool)$run->degraded,
            'msg_id' => $run->msg_id,
            'dialog_id' => intval($dialogs[$run->msg_id] ?? 0),
            'headline' => Compose::headline((string)($run->summary['headline'] ?? '')),
        ])->values();
        return Base::retSuccess('success', ['data' => $data, 'next' => $next]);
    }

    /**
     * @api {get} api/proactive/today 仪表盘「AI 今日」卡
     * @apiGroup proactive
     *
     * @apiSuccess {Object} data {state: sent（已发简报）| empty（今天没事）| off（简报关着）| hidden（不显示）, headline, counts, msg_id, dialog_id}
     */
    public function today()
    {
        $user = User::auth();
        $userid = intval($user->userid);
        $hidden = ['state' => 'hidden'];
        $assistant = AiEmployee::where('preset', AiEmployee::PRESET_ASSISTANT)->first();
        if (!Apps::isInstalled('ai') || !Routines::setting()['enabled'] || !$assistant || !EmployeeAccess::canUse($assistant, $userid, EmployeeAccess::departmentIds($user))) {
            return Base::retSuccess('success', $hidden);
        }
        $rows = AiTrigger::whereUserid($userid)->whereIn('key', [Routines::PAUSE, Routines::MORNING_BRIEF])->get();
        if (Routines::paused($rows->firstWhere('key', Routines::PAUSE))
            || !Routines::builtinEnabled(Routines::MORNING_BRIEF, $rows->firstWhere('key', Routines::MORNING_BRIEF))) {
            return Base::retSuccess('success', ['state' => 'off']);
        }
        if (!Schedule::isWorkday(Carbon::today())) {
            return Base::retSuccess('success', $hidden);
        }
        $run = AiTriggerRun::whereUserid($userid)->whereProjectId(0)
            ->where('key', Routines::MORNING_BRIEF)
            ->where('slot', '>=', Carbon::today())
            ->whereIn('status', [AiTriggerRun::SENT, AiTriggerRun::EMPTY])
            ->orderByDesc('slot')
            ->first();
        if (!$run) {
            return Base::retSuccess('success', $hidden);
        }
        if ($run->status === AiTriggerRun::EMPTY) {
            return Base::retSuccess('success', ['state' => 'empty']);
        }
        $msg = $run->msg_id ? WebSocketDialogMsg::whereId($run->msg_id)->first(['dialog_id', 'type', 'msg']) : null;
        return Base::retSuccess('success', [
            'state' => 'sent',
            'headline' => Compose::resolveHeadline((string)($run->summary['headline'] ?? ''), $msg, (bool)$run->degraded),
            'counts' => $run->summary['counts'] ?? null,
            'msg_id' => $run->msg_id,
            'dialog_id' => intval($msg->dialog_id ?? 0),
        ]);
    }

    /**
     * @api {get} api/proactive/setting 管理员设置（限管理员）
     * @apiGroup proactive
     *
     * @apiSuccess {Object} data {enabled: 总开关, daily_limit: 每人每天运行上限}
     */
    public function setting()
    {
        User::auth('admin');
        return Base::retSuccess('success', Routines::setting());
    }

    /**
     * @api {post} api/proactive/setting/save 保存管理员设置（限管理员）
     * @apiGroup proactive
     * @apiParam {Number} [enabled] 总开关
     * @apiParam {Number} [daily_limit] 每人每天运行上限，1–100
     */
    public function setting__save()
    {
        User::auth('admin');
        $this->assertPost();
        return Base::retSuccess('已保存', Routines::saveSetting(Request::only(['enabled', 'daily_limit'])));
    }
}
