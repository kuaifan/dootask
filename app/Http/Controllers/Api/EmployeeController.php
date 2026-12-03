<?php

namespace App\Http\Controllers\Api;

use App\Models\Project;
use App\Models\ProjectTask;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Module\AiEmployee\BackgroundModel;
use App\Module\AiEmployee\EmployeeDialog;
use App\Module\AiEmployee\EmployeeModel;
use App\Module\AiEmployee\EmployeeReply;
use App\Module\AiEmployee\EmployeeService;
use App\Module\AiEmployee\Usage;
use App\Module\AiProject\ProjectEmployees;
use App\Module\AiTask\TaskAssignments;
use App\Module\Apps;
use App\Module\Base;
use App\Module\Doo;
use Request;

/**
 * @apiDefine employee AI 员工
 */
class EmployeeController extends AbstractController
{
    private const FIELDS = ['name', 'avatar', 'intro', 'skills', 'model', 'scope', 'run_limit', 'run_limit_rules', 'instructions'];

    /**
     * @api {get} api/employee/lists 全部员工（限管理员）
     * @apiGroup employee
     *
     * @apiSuccess {Object} data {employees: 员工及配置, models: 所有能用的模型}
     */
    public function lists()
    {
        User::auth('admin');
        Apps::isInstalledThrow('ai');
        EmployeeService::ensureAssistant();
        return Base::retSuccess('success', [
            'employees' => EmployeeService::forAdmin(EmployeeService::all()),
            'models' => array_map(
                fn($model) => $model + ['source' => Doo::translate(EmployeeModel::SOURCE_NAMES[$model['type']])],
                EmployeeModel::enabled(EmployeeService::modelSetting())
            ),
        ]);
    }

    /**
     * @api {get} api/employee/available 我能用的员工
     * @apiGroup employee
     *
     * @apiSuccess {Array} data [{userid, name, avatar, preset, intro, today: {limit: 今天的上限，0 为不限, left: 剩余次数}}]
     */
    public function available()
    {
        $user = User::auth();
        return Base::retSuccess('success', EmployeeService::forMember($user, EmployeeService::availableFor($user)));
    }

    /**
     * @api {post} api/employee/create 新建员工（限管理员）
     * @apiGroup employee
     * @apiParam {String} name 名称，2-20 个字
     * @apiParam {String} [avatar] 头像
     * @apiParam {String} [intro] 简介
     * @apiParam {String} [preset] 预设：project，空为从空白新建
     * @apiParam {Array} skills 技能 key
     * @apiParam {Object} model {default: {type, name}, range: "all" 或 [{type, name}]}
     * @apiParam {Object} scope {users: {type: all|custom, departments, userids}, mention, project, task, mode: 成员最高能选的权限模式 ro|auto|full，默认 auto}
     * @apiParam {Number} [run_limit] 每人每天运行次数上限，0 为不限
     * @apiParam {Array} [run_limit_rules] 上限例外 [{departments, userids, limit}]，limit 为 0 表示不限；同时命中多条取最宽松的
     * @apiParam {String} [instructions] 补充说明
     */
    public function create()
    {
        User::auth('admin');
        $this->assertPost();
        Apps::isInstalledThrow('ai');
        $employee = EmployeeService::create(Request::only(array_merge(self::FIELDS, ['preset'])));
        return Base::retSuccess('创建成功', EmployeeService::forAdmin(collect([$employee]))[0] ?? null);
    }

    /**
     * @api {post} api/employee/update 修改员工（限管理员），只改传了的字段
     * @apiGroup employee
     * @apiParam {Number} userid 员工的账号 ID
     * @apiParam {Number} [status] 1 启用，0 停用（AI 助手不能停用）
     */
    public function update()
    {
        User::auth('admin');
        $this->assertPost();
        $employee = EmployeeService::byBot(intval(Request::input('userid')));
        if (!$employee) {
            return Base::retError('员工不存在');
        }
        $employee = EmployeeService::update($employee, Request::only(array_merge(self::FIELDS, ['status'])));
        return Base::retSuccess('修改成功', EmployeeService::forAdmin(collect([$employee]))[0] ?? null);
    }

    /**
     * @api {get} api/employee/dialog 员工私聊的状态：是否只读、可切换的模型和权限模式
     * @apiGroup employee
     * @apiParam {Number} dialog_id 会话 ID
     */
    public function dialog()
    {
        $user = User::auth();
        $dialog = WebSocketDialog::checkDialog(intval(Request::input('dialog_id')));
        $bot = EmployeeDialog::botOf($dialog, intval($user->userid));
        if (!$bot) {
            return Base::retError('员工不存在');
        }
        return Base::retSuccess('success', EmployeeDialog::state($dialog, $user, $bot));
    }

    /**
     * @api {post} api/employee/model 在员工私聊里切换模型（按会话记住）
     * @apiGroup employee
     * @apiParam {Number} dialog_id 会话 ID
     * @apiParam {String} type 模型来源
     * @apiParam {String} name 模型
     */
    public function model()
    {
        $user = User::auth();
        $this->assertPost();
        $dialog = WebSocketDialog::checkDialog(intval(Request::input('dialog_id')));
        $bot = EmployeeDialog::botOf($dialog, intval($user->userid));
        if (!$bot) {
            return Base::retError('员工不存在');
        }
        $type = trim((string)Request::input('type'));
        $name = trim((string)Request::input('name'));
        return Base::retSuccess('修改成功', EmployeeDialog::selectModel($dialog, $user, $bot, $type, $name));
    }

    /**
     * @api {post} api/employee/mode 在员工私聊里切换权限模式（按会话记住）
     * @apiDescription 只读：只查询；自动：删除、代发消息、改其他应用数据前确认；完全允许：都不确认。不能超过管理员给员工设的最高允许
     * @apiGroup employee
     * @apiParam {Number} dialog_id 会话 ID
     * @apiParam {String} mode ro|auto|full
     */
    public function mode()
    {
        $user = User::auth();
        $this->assertPost();
        $dialog = WebSocketDialog::checkDialog(intval(Request::input('dialog_id')));
        $bot = EmployeeDialog::botOf($dialog, intval($user->userid));
        if (!$bot) {
            return Base::retError('员工不存在');
        }
        $mode = EmployeeDialog::selectMode($dialog, $user, $bot, trim((string)Request::input('mode')));
        return Base::retSuccess('修改成功', ['mode' => $mode]);
    }

    /**
     * @api {post} api/employee/regenerate 在员工私聊里重新生成 / 编辑问题
     * @apiDescription 只能作用于所在分段的最后一条回复，仅发起人；传 text 表示先修改问题文本（图片保留）。回复和新发言一样经消息推送更新
     * @apiGroup employee
     * @apiParam {Number} msg_id  回复消息 ID
     * @apiParam {String} [text]  新的问题文本
     */
    public function regenerate()
    {
        $user = User::auth();
        $this->assertPost();
        $user->checkChatInformation();
        $text = Request::has('text') ? (string)Request::input('text') : null;
        EmployeeReply::regenerate($user, intval(Request::input('msg_id')), $text, [
            'locale' => Base::headerOrInput('language'),
        ]);
        return Base::retSuccess('success');
    }

    /**
     * @api {get} api/employee/background 后台功能用的模型（限管理员）
     * @apiGroup employee
     *
     * @apiSuccess {Object} data {features: [{key: translate|text|voice, choice: 指定的 {type, name}，null 为自动, current: 当前实际用的, options: 可指定的}]}
     */
    public function background()
    {
        User::auth('admin');
        Apps::isInstalledThrow('ai');
        return Base::retSuccess('success', BackgroundModel::state());
    }

    /**
     * @api {post} api/employee/background/save 保存后台功能用的模型（限管理员）
     * @apiGroup employee
     * @apiParam {Object} [translate] 翻译：{type, name}，null 为自动
     * @apiParam {Object} [text] 会话标题等短文本
     * @apiParam {Object} [voice] 语音转文字
     */
    public function background__save()
    {
        User::auth('admin');
        $this->assertPost();
        Apps::isInstalledThrow('ai');
        return Base::retSuccess('保存成功', BackgroundModel::save(Request::only(BackgroundModel::FEATURES)));
    }

    /**
     * @api {get} api/employee/usage AI 用量（限管理员）
     * @apiGroup employee
     * @apiParam {Number} [days] 近几天：7 或 30，默认 30
     *
     * @apiSuccess {Object} data {days, runs, tokens, members, trend: [{date, runs, tokens}], features: [{feature, runs, tokens}], employees: [{userid, runs, tokens}], users: [{userid, runs, tokens}], limited: [{userid, employee, times, days, last_date}]}
     */
    public function usage()
    {
        User::auth('admin');
        Apps::isInstalledThrow('ai');
        return Base::retSuccess('success', Usage::summary(intval(Request::input('days', 30))));
    }

    /**
     * @api {get} api/employee/project 项目里的员工（限项目负责人）
     * @apiGroup employee
     * @apiParam {Number} project_id 项目ID
     *
     * @apiSuccess {Object} data {employee: {userid, name, avatar}|null, enabler: {userid, nickname}|null, duties: {weekly_report, risk_check, task_complete, answer}, paused: 职责暂停的原因, options: 能放进项目的员工 [{userid, name, avatar, intro}], proactive_enabled: 管理员是否开着主动消息}
     */
    public function project()
    {
        $user = User::auth();
        Apps::isInstalledThrow('ai');
        $project = Project::userProject(intval(Request::input('project_id')), true, true);
        return Base::retSuccess('success', ProjectEmployees::detail($project, $user));
    }

    /**
     * @api {post} api/employee/project/save 放进 / 换掉 / 移除项目里的员工（限项目负责人），保存的人成为开启人
     * @apiGroup employee
     * @apiParam {Number} project_id 项目ID
     * @apiParam {Number} employee_userid 员工的机器人账号，0 为移除
     * @apiParam {Object} [duties] {weekly_report, risk_check, task_complete, answer}，没给的用默认
     */
    public function project__save()
    {
        $user = User::auth();
        $this->assertPost();
        Apps::isInstalledThrow('ai');
        $project = Project::userProject(intval(Request::input('project_id')), true, true);
        ProjectEmployees::save($project, $user, intval(Request::input('employee_userid')), Request::input('duties'));
        return Base::retSuccess('保存成功', ProjectEmployees::detail($project, $user));
    }

    /**
     * @api {get} api/employee/task 交给 AI 员工的任务（任务详情用）
     * @apiGroup employee
     * @apiParam {Number} task_id 任务ID
     *
     * @apiSuccess {Object} data {assignment: {task_id, employee: {userid, name, avatar}, userid: 指派人, status: working|review|help|failed, error, round, updated_at}|null, options: 我能交给的员工 [{userid, name, avatar, intro}]}
     */
    public function task()
    {
        $user = User::auth();
        Apps::isInstalledThrow('ai');
        $task = ProjectTask::userTask(intval(Request::input('task_id')));
        return Base::retSuccess('success', TaskAssignments::detail($task, $user));
    }

    /**
     * @api {post} api/employee/task/assign 把任务交给 AI 员工（能改这个任务的人；限未完成的主任务）
     * @apiGroup employee
     * @apiParam {Number} task_id 任务ID
     * @apiParam {Number} employee_userid 员工的机器人账号
     */
    public function task__assign()
    {
        $user = User::auth();
        $this->assertPost();
        Apps::isInstalledThrow('ai');
        $task = ProjectTask::userTask(intval(Request::input('task_id')));
        TaskAssignments::assign($task, $user, intval(Request::input('employee_userid')));
        return Base::retSuccess('已交给 AI 员工', TaskAssignments::detail($task, $user));
    }

    /**
     * @api {post} api/employee/task/review 审阅员工的产出（限任务负责人或指派人）
     * @apiGroup employee
     * @apiParam {Number} task_id 任务ID
     * @apiParam {String} action approve: 通过（结束指派）；revise: 再改改；retry: 没做成时重试
     * @apiParam {String} [feedback] 再改改的意见，revise 时必填
     */
    public function task__review()
    {
        $user = User::auth();
        $this->assertPost();
        Apps::isInstalledThrow('ai');
        $task = ProjectTask::userTask(intval(Request::input('task_id')));
        TaskAssignments::review($task, $user, (string)Request::input('action'), (string)Request::input('feedback'));
        return Base::retSuccess('操作成功', TaskAssignments::detail($task, $user));
    }

    /**
     * @api {post} api/employee/task/cancel 收回：停止运行并结束指派（限任务负责人或指派人）
     * @apiGroup employee
     * @apiParam {Number} task_id 任务ID
     */
    public function task__cancel()
    {
        $user = User::auth();
        $this->assertPost();
        Apps::isInstalledThrow('ai');
        $task = ProjectTask::userTask(intval(Request::input('task_id')));
        TaskAssignments::cancel($task, $user);
        return Base::retSuccess('已收回', TaskAssignments::detail($task, $user));
    }
}
