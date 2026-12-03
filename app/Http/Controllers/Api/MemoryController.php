<?php

namespace App\Http\Controllers\Api;

use App\Models\User;
use App\Module\AiMemory\Focus;
use App\Module\AiMemory\Memories;
use App\Module\Base;
use Carbon\Carbon;
use Request;

/**
 * @apiDefine memory AI 关注与记忆
 */
class MemoryController extends AbstractController
{
    /**
     * @api {get} api/memory/lists 我的记忆和关注
     *
     * @apiDescription 需要token身份。只返回本人的，管理员也看不到别人的
     * @apiVersion 1.0.0
     * @apiGroup memory
     * @apiName lists
     *
     * @apiSuccess {Object} data {memories: [{id, content, employee: {userid, nickname}|null, created_at}], memory_limit, focus: {projects: [{id, name}], users: [{userid, nickname}], goals: [], options: {projects}, limits}}
     */
    public function lists()
    {
        $user = User::auth();
        $userid = intval($user->userid);
        return Base::retSuccess('success', [
            'memories' => Memories::lists($userid),
            'memory_limit' => Memories::LIMIT,
            'focus' => Focus::state($userid, Carbon::now()),
        ]);
    }

    /**
     * @api {post} api/memory/add 记一条
     *
     * @apiDescription 需要token身份。AI 员工在私聊里用本人的身份调用；内容相同的不重复记
     * @apiVersion 1.0.0
     * @apiGroup memory
     * @apiName add
     *
     * @apiParam {String} content       内容，最多 200 字
     * @apiParam {Number} [employee]    记下的员工（机器人 userid）
     *
     * @apiSuccess {Object} data {id, content}
     */
    public function add()
    {
        $user = User::auth();
        $this->assertPost();
        $memory = Memories::add(intval($user->userid), trim((string)Request::input('content')), intval(Request::input('employee')));
        return Base::retSuccess('已记住', ['id' => $memory->id, 'content' => $memory->content]);
    }

    /**
     * @api {post} api/memory/delete 删一条
     *
     * @apiVersion 1.0.0
     * @apiGroup memory
     * @apiName delete
     *
     * @apiParam {Number} id
     */
    public function delete()
    {
        $user = User::auth();
        $this->assertPost();
        Memories::delete(intval($user->userid), intval(Request::input('id')));
        return Base::retSuccess('已删除');
    }

    /**
     * @api {post} api/memory/clear 清空我的全部记忆
     *
     * @apiVersion 1.0.0
     * @apiGroup memory
     * @apiName clear
     */
    public function clear()
    {
        $user = User::auth();
        $this->assertPost();
        Memories::clear(intval($user->userid));
        return Base::retSuccess('已清空');
    }

    /**
     * @api {post} api/memory/focus 保存我的关注
     *
     * @apiDescription 需要token身份。本周目标到下周一自动清空
     * @apiVersion 1.0.0
     * @apiGroup memory
     * @apiName focus
     *
     * @apiParam {Array} [projects]   重点项目 ID，最多 10 个
     * @apiParam {Array} [users]      重点的人 userid，最多 20 个
     * @apiParam {Array} [goals]      本周目标，最多 5 条、每条 100 字
     *
     * @apiSuccess {Object} data 同 lists 的 focus
     */
    public function focus()
    {
        $user = User::auth();
        $this->assertPost();
        $userid = intval($user->userid);
        $now = Carbon::now();
        Focus::save(
            $userid,
            array_filter((array)Request::input('projects', []), 'is_numeric'),
            array_filter((array)Request::input('users', []), 'is_numeric'),
            array_filter((array)Request::input('goals', []), 'is_string'),
            $now
        );
        return Base::retSuccess('已保存', Focus::state($userid, $now));
    }
}
