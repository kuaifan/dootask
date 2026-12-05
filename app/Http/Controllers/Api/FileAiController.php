<?php

namespace App\Http\Controllers\Api;

use App\Models\User;
use App\Module\AiFile\AiFileException;
use App\Module\AiFile\FileAiService;
use App\Module\Base;
use Request;

/**
 * @apiDefine fileAi
 *
 * AI 文件深度读写
 */
class FileAiController extends AbstractController
{
    /**
     * 固定前缀路由 file/ai/{action}，Laravel 会先传动态参数 $action，再传默认 $method
     */
    public function __invoke($action, $method = 'ai')
    {
        return parent::__invoke($method, $action);
    }

    /**
     * @api {get} api/file/ai/outline 获取文件大纲与版本信息
     *
     * @apiDescription 需要token身份，供 AI 助手/MCP 低 token 探测文件结构、权限与支持的能力
     * @apiVersion 1.0.0
     * @apiGroup fileAi
     * @apiName ai__outline
     *
     * @apiParam {Number} id            文件ID
     * @apiParam {Number} [depth=3]     标题或树形展开深度（1-6）
     */
    public function ai__outline()
    {
        return $this->handle(function () {
            $user = User::auth();
            $id = intval(Request::input('id'));
            if ($id <= 0) {
                return Base::retError('参数错误');
            }
            $data = (new FileAiService())->outline($user, $id, [
                'depth' => intval(Request::input('depth', 3)),
            ]);
            return Base::retSuccess('success', $data);
        });
    }

    /**
     * @api {get} api/file/ai/read 分片或按视图读取文件内容
     *
     * @apiDescription 需要token身份，支持按行、按章节、按字符分页及视图切换（default/markdown/html/raw）
     * @apiVersion 1.0.0
     * @apiGroup fileAi
     * @apiName ai__read
     *
     * @apiParam {Number} id                文件ID
     * @apiParam {String} [view=default]    视图：default/markdown/html/raw/mind_outline/json/summary/xml/table
     * @apiParam {Number} [start_line]      起始行（1-based）
     * @apiParam {Number} [end_line]        结束行（1-based）
     * @apiParam {String} [section_id]      章节ID（来自 outline）
     * @apiParam {String} [node_id]         思维导图节点ID
     * @apiParam {Number} [depth]           思维导图展开深度
     * @apiParam {String} [page_id]         流程图页面ID
     * @apiParam {String} [sheet]           Excel 工作表名或索引
     * @apiParam {String} [range]           Excel 单元格范围（如 A1:H50）
     * @apiParam {Boolean} [include_formulas] Excel 是否附带公式源码
     * @apiParam {Number} [slide_from]      PPT 起始页（1-based）
     * @apiParam {Number} [slide_to]        PPT 结束页（1-based）
     * @apiParam {Number} [offset]          字符分页起始位置
     * @apiParam {Number} [limit]           字符分页长度（最大50000）
     * @apiParam {Number} [history_id]      历史版本ID
     */
    public function ai__read()
    {
        return $this->handle(function () {
            $user = User::auth();
            $id = intval(Request::input('id'));
            if ($id <= 0) {
                return Base::retError('参数错误');
            }
            $options = [
                'view' => (string) Request::input('view', 'default'),
                'section_id' => (string) Request::input('section_id', ''),
                'node_id' => (string) Request::input('node_id', ''),
                'page_id' => (string) Request::input('page_id', ''),
                'history_id' => intval(Request::input('history_id', 0)),
            ];
            foreach (['start_line', 'end_line', 'offset', 'limit', 'depth', 'slide_from', 'slide_to'] as $intKey) {
                if (Request::has($intKey)) {
                    $options[$intKey] = intval(Request::input($intKey));
                }
            }
            if (Request::has('sheet')) {
                $options['sheet'] = Request::input('sheet');
            }
            if (Request::has('range')) {
                $options['range'] = (string) Request::input('range');
            }
            if (Request::has('include_formulas')) {
                $options['include_formulas'] = Request::input('include_formulas');
            }
            $data = (new FileAiService())->read($user, $id, $options);
            return Base::retSuccess('success', $data);
        });
    }

    /**
     * @api {post} api/file/ai/patch 结构化局部修改文件
     *
     * @apiDescription 需要token身份与写权限，必须带 base_version_id 乐观锁；支持 dry_run 预演 diff
     * @apiVersion 1.0.0
     * @apiGroup fileAi
     * @apiName ai__patch
     *
     * @apiParam {Number} id                文件ID
     * @apiParam {Number} base_version_id   读取时获得的版本号（FileContent.id，空白文件为0）
     * @apiParam {Array}  operations        原子操作数组（replace/replace_lines/insert_after_heading/append）
     * @apiParam {Boolean} [dry_run=false]  为 true 时仅返回 diff 预览不落盘
     * @apiParam {String} [summary]         修改摘要（最多120字）
     */
    public function ai__patch()
    {
        return $this->handle(function () {
            $user = User::auth();
            $id = intval(Request::input('id'));
            if ($id <= 0 || !Request::has('base_version_id')) {
                return Base::retError('参数错误');
            }
            $baseVersionId = intval(Request::input('base_version_id'));
            $operations = Request::input('operations');
            if (is_string($operations)) {
                $operations = Base::json2array($operations);
            }
            if (!is_array($operations)) {
                return Base::retError('operations 必须为数组');
            }
            $dryRun = filter_var(Request::input('dry_run', false), FILTER_VALIDATE_BOOLEAN);
            $summary = (string) Request::input('summary', '');
            $conflictPolicy = (string) Request::input('conflict_policy', 'reject');

            $data = (new FileAiService())->patch($user, $id, $baseVersionId, $operations, $dryRun, $summary, $conflictPolicy);
            return Base::retSuccess($dryRun ? '预演成功' : '保存成功', $data);
        });
    }

    /**
     * @api {post} api/file/ai/write 整篇覆盖写入文件
     *
     * @apiDescription 需要token身份与写权限，必须带 base_version_id 乐观锁；支持 dry_run 预演
     * @apiVersion 1.0.0
     * @apiGroup fileAi
     * @apiName ai__write
     *
     * @apiParam {Number} id                文件ID
     * @apiParam {Number} base_version_id   读取时获得的版本号（空白文件为0）
     * @apiParam {String} input_format      写入格式：markdown/html/raw
     * @apiParam {String} content           新内容
     * @apiParam {Boolean} [dry_run=false]  为 true 时仅返回 diff 预览不落盘
     * @apiParam {String} [summary]         修改摘要
     */
    public function ai__write()
    {
        return $this->handle(function () {
            $user = User::auth();
            $id = intval(Request::input('id'));
            if ($id <= 0 || !Request::has('base_version_id')) {
                return Base::retError('参数错误');
            }
            $baseVersionId = intval(Request::input('base_version_id'));
            $inputFormat = (string) Request::input('input_format', 'raw');
            $content = (string) Request::input('content', '');
            $dryRun = filter_var(Request::input('dry_run', false), FILTER_VALIDATE_BOOLEAN);
            $summary = (string) Request::input('summary', '');
            $conflictPolicy = (string) Request::input('conflict_policy', 'reject');

            $data = (new FileAiService())->write($user, $id, $baseVersionId, $inputFormat, $content, $dryRun, $summary, $conflictPolicy);
            return Base::retSuccess($dryRun ? '预演成功' : '保存成功', $data);
        });
    }

    /**
     * @api {post} api/file/ai/create 创建文件并一步写入内容
     *
     * @apiDescription 需要token身份，支持 document(md/text)、code、txt
     * @apiVersion 1.0.0
     * @apiGroup fileAi
     * @apiName ai__create
     *
     * @apiParam {String} name              文件名称（2-100字）
     * @apiParam {String} type              文件类型：document/code/txt
     * @apiParam {Number} [pid=0]           父文件夹ID
     * @apiParam {String} [ext]             扩展名（document 默认 md，可传 text 建富文本）
     * @apiParam {String} [input_format]    写入格式：markdown/html/raw
     * @apiParam {String} [content]         初始内容
     * @apiParam {String} [summary]         摘要
     */
    public function ai__create()
    {
        return $this->handle(function () {
            $user = User::auth();
            $pid = intval(Request::input('pid', 0));
            $name = (string) Request::input('name', '');
            $type = (string) Request::input('type', '');
            $ext = (string) Request::input('ext', '');
            $inputFormat = (string) Request::input('input_format', '');
            $content = Request::has('content') ? (string) Request::input('content') : null;
            $summary = (string) Request::input('summary', '');

            $data = (new FileAiService())->create($user, $pid, $name, $type, $ext, $inputFormat, $content, $summary);
            return Base::retSuccess('添加成功', $data);
        });
    }

    /**
     * @api {post} api/file/ai/rollback 撤销至指定历史版本
     *
     * @apiDescription 需要token身份与写权限，用于一键撤销 AI 写入
     * @apiVersion 1.0.0
     * @apiGroup fileAi
     * @apiName ai__rollback
     *
     * @apiParam {Number} id                文件ID
     * @apiParam {Number} target_version_id 目标历史版本ID（FileContent.id）
     * @apiParam {String} [summary]         摘要
     */
    public function ai__rollback()
    {
        return $this->handle(function () {
            $user = User::auth();
            $id = intval(Request::input('id'));
            $targetVersionId = intval(Request::input('target_version_id'));
            if ($id <= 0 || $targetVersionId <= 0) {
                return Base::retError('参数错误');
            }
            $summary = (string) Request::input('summary', '');
            $data = (new FileAiService())->rollback($user, $id, $targetVersionId, $summary);
            return Base::retSuccess('还原成功', $data);
        });
    }

    /**
     * @api {get} api/file/ai/attachment 授权读取任务附件或消息文件
     *
     * @apiDescription 需要token身份，按实体校验任务/会话权限后提取文本
     * @apiVersion 1.0.0
     * @apiGroup fileAi
     * @apiName ai__attachment
     *
     * @apiParam {String} entity_type       实体类型：task_file/message_file
     * @apiParam {Number} entity_id         附件ID（message_file 也兼容传消息ID）
     * @apiParam {Number} [offset=0]        字符分页起始位置
     * @apiParam {Number} [limit=50000]     字符分页长度
     */
    public function ai__attachment()
    {
        return $this->handle(function () {
            $user = User::auth();
            $entityType = (string) Request::input('entity_type', '');
            $entityId = intval(Request::input('entity_id', 0));
            $offset = intval(Request::input('offset', 0));
            $limit = intval(Request::input('limit', 50000));

            $data = (new FileAiService())->attachment($user, $entityType, $entityId, $offset, $limit);
            return Base::retSuccess('success', $data);
        });
    }

    /**
     * @param callable(): array<string, mixed> $callback
     * @return array<string, mixed>
     */
    private function handle(callable $callback): array
    {
        try {
            return $callback();
        } catch (AiFileException $e) {
            return Base::retError($e->getMessage(), $e->toErrorData());
        }
    }
}
