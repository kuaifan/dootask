<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\FileAiController;
use App\Models\File;
use App\Models\FileContent;
use App\Models\FileUser;
use App\Models\User;
use App\Models\WebSocket;
use App\Module\AiFile\Adapters\AttachmentAdapter;
use App\Module\AiFile\AiFileException;
use App\Module\AiFile\FileAiService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Tests\TestCase;

class FileAiIntegrationTest extends TestCase
{
    use DatabaseTransactions;

    /** @var string[] 测试期间创建的临时文件路径，结束后清理 */
    private array $createdPaths = [];

    protected function tearDown(): void
    {
        foreach ($this->createdPaths as $path) {
            if (is_file($path)) {
                @unlink($path);
            }
        }
        $this->createdPaths = [];
        parent::tearDown();
    }

    public function test_route_maps_action_to_file_ai_controller(): void
    {
        foreach (['outline', 'read', 'patch', 'write', 'create', 'rollback', 'attachment'] as $action) {
            $route = app('router')->getRoutes()->match(Request::create("/api/file/ai/{$action}", 'POST'));
            $this->assertSame(FileAiController::class, $route->getActionName());
            $this->assertSame('ai', $route->parameter('method'));
            $this->assertSame($action, $route->parameter('action'));
        }
    }

    public function test_full_ai_file_lifecycle_with_optimistic_lock_and_rollback(): void
    {
        $owner = $this->makeUser('aifile_owner');
        $reader = $this->makeUser('aifile_reader');
        $outsider = $this->makeUser('aifile_outsider');

        $service = new FileAiService();

        // 1. 创建富文本文件并一步写入 Markdown 转兼容 HTML
        $created = $service->create(
            $owner,
            0,
            'AI深度集成测试文档',
            'document',
            'text',
            'markdown',
            "# 第一章\n\n初始内容\n\n- [ ] 待办1",
            '初始化测试文档'
        );
        $fileId = intval($created['meta']['file_id']);
        $v1 = intval($created['version_id']);
        $this->assertGreaterThan(0, $fileId);
        $this->assertGreaterThan(0, $v1);
        $this->trackFileContentPaths($fileId);

        // 2. 共享只读权限给 reader
        FileUser::createInstance([
            'file_id' => $fileId,
            'userid' => $reader->userid,
            'permission' => 0,
        ])->save();
        File::whereId($fileId)->update(['share' => 1, 'pshare' => $fileId]);

        // 3. outline & read 校验
        $outline = $service->outline($owner, $fileId);
        $this->assertSame(['read', 'patch', 'write', 'rollback'], $outline['capabilities']);
        $this->assertSame($v1, $outline['meta']['version_id']);

        $readerOutline = $service->outline($reader, $fileId);
        $this->assertSame(['read'], $readerOutline['capabilities']);

        $readHtml = $service->read($owner, $fileId, ['view' => 'html']);
        $this->assertStringContainsString('<ul class="tox-checklist">', $readHtml['content']);

        // 4. dry_run 预演不产生新版本
        $preview = $service->patch($owner, $fileId, $v1, [
            ['op' => 'replace', 'old_text' => '初始内容', 'new_text' => '修改后的内容'],
        ], true, '预演修改');
        $this->assertTrue($preview['dry_run']);
        $this->assertSame($v1, $preview['version_id']);
        $this->assertGreaterThan(0, $preview['diff']['added_lines']);

        // 5. 正式 patch 落盘，生成 v2
        $patched = $service->patch($owner, $fileId, $v1, [
            ['op' => 'replace', 'old_text' => '初始内容', 'new_text' => '修改后的内容'],
        ], false, '更新第一章正文');
        $v2 = intval($patched['version_id']);
        $this->assertFalse($patched['dry_run']);
        $this->assertGreaterThan($v1, $v2);
        $this->assertSame($v1, $patched['prev_version_id']);
        $this->trackFileContentPaths($fileId);

        $latestRow = FileContent::find($v2);
        $this->assertSame(FileAiService::SOURCE_AI, $latestRow?->source);
        $this->assertSame('更新第一章正文', $latestRow?->summary);

        // 6. 用旧版本号 v1 再次写入必须触发 version_conflict
        try {
            $service->patch($owner, $fileId, $v1, [
                ['op' => 'append', 'content' => '冲突追加'],
            ]);
            $this->fail('Expected version_conflict exception');
        } catch (AiFileException $e) {
            $this->assertSame(AiFileException::VERSION_CONFLICT, $e->getErrorCode());
            $this->assertSame($v2, $e->toErrorData()['current_version_id']);
        }

        // 7. 只读用户尝试 patch 必须被拒
        try {
            $service->patch($reader, $fileId, $v2, [
                ['op' => 'append', 'content' => '越权写入'],
            ]);
            $this->fail('Expected permission exception for read-only user');
        } catch (\Throwable $e) {
            $this->assertStringContainsString('没有修改写入权限', $e->getMessage());
        }

        // 8. 路径归属鉴权（加固 file/fetch）：owner/reader 可读，outsider 与穿越路径被拒
        $contentArr = json_decode((string) $latestRow->getRawOriginal('content'), true);
        $diskRelPath = (string) ($contentArr['url'] ?? '');
        $this->assertSame($diskRelPath, AttachmentAdapter::authorizeFetchPath($owner, $diskRelPath));
        $this->assertSame($diskRelPath, AttachmentAdapter::authorizeFetchPath($reader, $diskRelPath));

        try {
            AttachmentAdapter::authorizeFetchPath($outsider, $diskRelPath);
            $this->fail('Expected permission exception for outsider');
        } catch (\Throwable $e) {
            $this->assertStringContainsString('没有查看访问权限', $e->getMessage());
        }

        try {
            AttachmentAdapter::authorizeFetchPath($owner, 'uploads/../../.env');
            $this->fail('Expected path traversal rejection');
        } catch (AiFileException $e) {
            $this->assertSame(AiFileException::PERMISSION_DENIED, $e->getErrorCode());
        }

        // 9. 一键回滚至 v1
        $rolled = $service->rollback($owner, $fileId, $v1, '撤销测试');
        $v3 = intval($rolled['version_id']);
        $this->assertGreaterThan($v2, $v3);
        $this->assertSame($v1, $rolled['restored_from_id']);

        $afterRollback = $service->read($owner, $fileId, ['view' => 'html']);
        $this->assertStringContainsString('初始内容', $afterRollback['content']);
        $this->assertStringNotContainsString('修改后的内容', $afterRollback['content']);
    }

    public function test_p1_mind_drawio_and_office_active_editor_conflict_policies(): void
    {
        $owner = $this->makeUser('aifile_p1_owner');
        $service = new FileAiService();

        // 1. 思维导图 create + outline + patch
        $mind = $service->create($owner, 0, '产品脑图', 'mind', 'mind', 'mind_outline', "- 核心目标\n  - 增长");
        $mindId = intval($mind['meta']['file_id']);
        $mindV1 = intval($mind['version_id']);
        $this->trackFileContentPaths($mindId);

        $mindOutline = $service->outline($owner, $mindId);
        $rootId = (string) $mindOutline['outline']['root_id'];
        $mindPatched = $service->patch($owner, $mindId, $mindV1, [
            ['op' => 'mind_add_child', 'parent_id' => $rootId, 'text' => '稳定性'],
        ], false, '新增稳定性分支');
        $this->assertGreaterThan($mindV1, intval($mindPatched['version_id']));
        $this->trackFileContentPaths($mindId);

        // 2. 流程图 create(mermaid) + read(summary)
        $drawio = $service->create($owner, 0, '发布流程', 'drawio', 'drawio', 'mermaid', "flowchart LR\nA[开发] --> B[测试]");
        $drawioId = intval($drawio['meta']['file_id']);
        $this->trackFileContentPaths($drawioId);
        $drawioRead = $service->read($owner, $drawioId, ['view' => 'summary']);
        $this->assertStringContainsString('开发', $drawioRead['content']);
        $this->assertStringContainsString('测试', $drawioRead['content']);

        // 3. Excel create + 无在线编辑时 patch 成功 + 模拟 OnlyOffice 在线互斥（reject vs copy）
        $excel = $service->create(
            $owner,
            0,
            '季度预算',
            'excel',
            'xlsx',
            'markdown',
            "| 项目 | 预算 |\n| --- | --- |\n| 服务器 | 5000 |"
        );
        $excelId = intval($excel['meta']['file_id']);
        $excelV1 = intval($excel['version_id']);
        $this->trackFileContentPaths($excelId);

        // 无在线编辑者：原地更新成功
        $excelPatched = $service->patch($owner, $excelId, $excelV1, [
            ['op' => 'excel_set_cells', 'sheet' => 'Sheet1', 'cells' => ['B2' => 6000]],
        ], false, '调整服务器预算');
        $excelV2 = intval($excelPatched['version_id']);
        $this->assertGreaterThan($excelV1, $excelV2);
        $this->trackFileContentPaths($excelId);

        // 模拟某成员在 OnlyOffice 打开该文件
        $ws = new WebSocket();
        $ws->fd = 999888;
        $ws->userid = $owner->userid;
        $ws->path = "/single/file/{$excelId}";
        $ws->save();

        $outlineDuringEdit = $service->outline($owner, $excelId);
        $this->assertSame(1, $outlineDuringEdit['outline']['office_active_editors']);

        // 默认 conflict_policy=reject 必须拦截，防止覆盖协同缓存
        try {
            $service->patch($owner, $excelId, $excelV2, [
                ['op' => 'excel_set_cells', 'sheet' => 'Sheet1', 'cells' => ['B2' => 9999]],
            ]);
            $this->fail('Expected office_editing_active exception');
        } catch (AiFileException $e) {
            $this->assertSame(AiFileException::OFFICE_EDITING_ACTIVE, $e->getErrorCode());
        }

        // conflict_policy=copy 自动另存副本，原文件版本保持 v2 不变
        $copied = $service->patch($owner, $excelId, $excelV2, [
            ['op' => 'excel_set_cells', 'sheet' => 'Sheet1', 'cells' => ['B2' => 8888]],
        ], false, '在线冲突另存副本', 'copy');
        $copyId = intval($copied['file_id']);
        $this->assertNotSame($excelId, $copyId);
        $this->assertSame($excelId, intval($copied['copied_from_file_id']));
        $this->trackFileContentPaths($copyId);

        $originRead = $service->read($owner, $excelId);
        $copyRead = $service->read($owner, $copyId);
        $this->assertStringContainsString('6000', $originRead['content']);
        $this->assertStringContainsString('8888', $copyRead['content']);
    }

    private function makeUser(string $prefix): User
    {
        $suffix = substr(md5(uniqid($prefix, true)), 0, 8);
        $user = new User();
        $user->email = "{$prefix}_{$suffix}@example.test";
        $user->nickname = $prefix;
        $user->encrypt = 'test';
        $user->password = 'secret';
        $user->save();
        return $user->fresh();
    }

    private function trackFileContentPaths(int $fileId): void
    {
        $rows = FileContent::whereFid($fileId)->get();
        foreach ($rows as $row) {
            $decoded = json_decode((string) $row->getRawOriginal('content'), true);
            $url = is_array($decoded) ? (string) ($decoded['url'] ?? '') : '';
            if ($url !== '') {
                $this->createdPaths[] = public_path($url);
            }
        }
    }
}
