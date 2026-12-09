<?php

namespace App\Http\Controllers\Api;

use App\Models\User;
use App\Module\Base;
use App\Module\ProjectField\ProjectFieldService;
use Request;

/**
 * @apiDefine projectField 任务自定义字段
 */
class ProjectFieldController extends AbstractController
{
    /**
     * 固定前缀路由 project/field/{action}，Laravel 会先传动态参数 $action，再传默认 $method
     */
    public function __invoke($action, $method = 'field')
    {
        return parent::__invoke($method, $action);
    }

    /**
     * @api {get} api/project/field/list 获取自定义字段列表
     * @apiGroup projectField
     * @apiName field__list
     * @apiParam {Number} [project_id=0] 项目ID（0=仅全局字段，>0=全局+项目字段）
     * @apiParam {Number} [include_disabled=0] 是否包含项目已弃用的全局字段（1=包含）
     */
    public function field__list()
    {
        $user = User::auth();
        $projectId = max(0, intval(Request::input('project_id', 0)));
        $includeDisabled = intval(Request::input('include_disabled', 0)) === 1;
        if ($projectId > 0) {
            ProjectFieldService::assertCanViewProjectFields($user, $projectId);
        }
        $lists = ProjectFieldService::listFields($projectId, $includeDisabled);
        return Base::retSuccess('success', ['lists' => $lists]);
    }

    /**
     * @api {post} api/project/field/save 新建或编辑自定义字段
     * @apiGroup projectField
     * @apiName field__save
     * @apiParam {Number} [id] 字段ID（编辑时传）
     * @apiParam {Number} [project_id=0] 项目ID（0=全局字段，仅管理员）
     * @apiParam {String} name 字段名称
     * @apiParam {String} type 字段类型
     * @apiParam {String} [description] 字段说明
     * @apiParam {Object} [config] 类型配置
     * @apiParam {Mixed} [default_value] 默认值
     * @apiParam {Number} [is_required=0] 是否必填
     * @apiParam {Number} [show_in_card=0] 看板卡片展示
     * @apiParam {Number} [show_in_table=1] 表格视图展示
     */
    public function field__save()
    {
        $user = User::auth();
        $item = ProjectFieldService::saveField($user, Request::all());
        $isEdit = intval(Request::input('id', 0)) > 0;
        return Base::retSuccess($isEdit ? '修改成功' : '添加成功', $item);
    }

    /**
     * @api {post} api/project/field/sort 调整自定义字段排序
     * @apiGroup projectField
     * @apiName field__sort
     * @apiParam {Number} [project_id=0] 项目ID（0=全局字段）
     * @apiParam {Array} ids 排序后的字段ID数组
     */
    public function field__sort()
    {
        $user = User::auth();
        $projectId = max(0, intval(Request::input('project_id', 0)));
        $ids = Request::input('ids', []);
        if (!is_array($ids)) {
            return Base::retError('参数错误');
        }
        ProjectFieldService::sortFields($user, $projectId, $ids);
        return Base::retSuccess('保存成功');
    }

    /**
     * @api {get} api/project/field/usage 查询自定义字段使用统计
     * @apiGroup projectField
     * @apiName field__usage
     * @apiParam {Number} id 字段ID
     */
    public function field__usage()
    {
        $user = User::auth();
        $id = intval(Request::input('id', 0));
        if ($id <= 0) {
            return Base::retError('参数错误');
        }
        return Base::retSuccess('success', ProjectFieldService::fieldUsage($user, $id));
    }

    /**
     * @api {post} api/project/field/delete 删除自定义字段
     * @apiGroup projectField
     * @apiName field__delete
     * @apiParam {Number} id 字段ID
     */
    public function field__delete()
    {
        $user = User::auth();
        $id = intval(Request::input('id', 0));
        if ($id <= 0) {
            return Base::retError('参数错误');
        }
        ProjectFieldService::deleteField($user, $id);
        return Base::retSuccess('删除成功');
    }

    /**
     * @api {post} api/project/field/toggle 项目内启用或弃用全局字段
     * @apiGroup projectField
     * @apiName field__toggle
     * @apiParam {Number} project_id 项目ID
     * @apiParam {Number} field_id 全局字段ID
     * @apiParam {Number} enabled 1=启用 0=弃用
     */
    public function field__toggle()
    {
        $user = User::auth();
        $projectId = intval(Request::input('project_id', 0));
        $fieldId = intval(Request::input('field_id', 0));
        $enabled = intval(Request::input('enabled', 1)) === 1;
        if ($projectId <= 0 || $fieldId <= 0) {
            return Base::retError('参数错误');
        }
        $result = ProjectFieldService::toggleGlobalField($user, $projectId, $fieldId, $enabled);
        return Base::retSuccess($enabled ? '已启用' : '已弃用', $result);
    }

    /**
     * @api {post} api/project/field/value 更新任务自定义字段值
     * @apiGroup projectField
     * @apiName field__value
     * @apiParam {Number} task_id 任务ID
     * @apiParam {Object} values 字段值映射 { field_id: value }
     */
    public function field__value()
    {
        $user = User::auth();
        $taskId = intval(Request::input('task_id', 0));
        $values = Request::input('values', []);
        if ($taskId <= 0 || !is_array($values)) {
            return Base::retError('参数错误');
        }
        $data = ProjectFieldService::saveTaskValues($user, $taskId, $values);
        return Base::retSuccess('保存成功', $data);
    }

    /**
     * @api {get} api/project/field/move_preview 跨项目移动或复制自定义字段预检
     * @apiGroup projectField
     * @apiName field__move_preview
     * @apiParam {Number} task_id 任务ID
     * @apiParam {Number} target_project_id 目标项目ID
     */
    public function field__move_preview()
    {
        $user = User::auth();
        $taskId = intval(Request::input('task_id', 0));
        $targetProjectId = intval(Request::input('target_project_id', 0));
        if ($taskId <= 0 || $targetProjectId <= 0) {
            return Base::retError('参数错误');
        }
        $preview = ProjectFieldService::buildMovePreview($user, $taskId, $targetProjectId);
        return Base::retSuccess('success', $preview);
    }
}
