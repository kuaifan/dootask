<?php

namespace Tests\Unit;

use App\Models\File;
use App\Module\AiFile\Adapters\DrawioAdapter;
use App\Module\AiFile\Adapters\MindAdapter;
use App\Module\AiFile\Adapters\OfficeAdapter;
use App\Module\AiFile\AiFileException;
use App\Module\TextExtractor;
use Tests\TestCase;

class AiFileP1AdaptersTest extends TestCase
{
    /** @var string[] */
    private array $tempFiles = [];

    protected function tearDown(): void
    {
        foreach ($this->tempFiles as $path) {
            if (is_file($path)) {
                @unlink($path);
            }
        }
        $this->tempFiles = [];
        parent::tearDown();
    }

    public function test_mind_adapter_outline_read_patch_and_plain_text(): void
    {
        $file = new File();
        $file->name = 'Q4规划';
        $file->type = 'mind';
        $file->ext = 'mind';

        $adapter = new MindAdapter();
        $outlineMd = <<<'MD'
- Q4 路线图
  - 基础设施
    - AI 文件集成
    - 搜索升级
  - 体验优化
MD;

        $written = $adapter->write($file, '', 'mind_outline', $outlineMd);
        $decoded = json_decode($written['raw_content'], true);
        $this->assertSame('Q4 路线图', $decoded['root']['data']['text']);
        $this->assertCount(2, $decoded['root']['children']);

        $rootId = $decoded['root']['data']['id'];
        $infraId = $decoded['root']['children'][0]['data']['id'];
        $aiNodeId = $decoded['root']['children'][0]['children'][0]['data']['id'];
        $uxId = $decoded['root']['children'][1]['data']['id'];

        $outline = $adapter->outline($file, $written['raw_content'], ['depth' => 1]);
        $this->assertSame(5, $outline['total_nodes']);
        $this->assertStringContainsString('(+2 children)', $outline['tree']);

        $subRead = $adapter->read($file, $written['raw_content'], ['node_id' => $infraId]);
        $this->assertStringContainsString('AI 文件集成', $subRead['content']);
        $this->assertStringNotContainsString('体验优化', $subRead['content']);

        // 增量 Patch：改名 + 新增子树 + 移动 + 校验纯文本提取
        $patched = $adapter->patch($file, $written['raw_content'], [
            ['op' => 'mind_update_node', 'node_id' => $aiNodeId, 'text' => 'AI 文件深度集成', 'priority' => 1, 'note' => 'P1里程碑'],
            ['op' => 'mind_add_child', 'parent_id' => $uxId, 'text' => '移动端手势', 'children' => ['右滑返回']],
            ['op' => 'mind_move_node', 'node_id' => $aiNodeId, 'target_parent_id' => $uxId, 'index' => 0],
        ]);

        $plain = MindAdapter::extractPlainText($patched['raw_content']);
        $this->assertStringContainsString('AI 文件深度集成', $plain);
        $this->assertStringContainsString('P1里程碑', $plain);
        $this->assertStringContainsString('右滑返回', $plain);

        // 禁止删除根节点
        $this->expectException(AiFileException::class);
        $adapter->patch($file, $patched['raw_content'], [
            ['op' => 'mind_delete_node', 'node_id' => $rootId],
        ]);
    }

    public function test_drawio_adapter_mermaid_compressed_read_and_patch(): void
    {
        $file = new File();
        $file->name = '审批流程';
        $file->type = 'drawio';
        $file->ext = 'drawio';

        $adapter = new DrawioAdapter();
        $mermaid = <<<'MERMAID'
flowchart TD
    A[提交申请] --> B{金额是否超限}
    B -->|是| C(总监审批)
    B -->|否| D((自动通过))
    C --> E[(归档入库)]
MERMAID;

        $written = $adapter->write($file, '', 'mermaid', $mermaid);
        $this->assertStringContainsString('<mxfile', $written['raw_content']);
        $this->assertStringContainsString('<mxGraphModel', $written['raw_content']);

        $outline = $adapter->outline($file, $written['raw_content']);
        $this->assertCount(1, $outline['pages']);
        $this->assertCount(5, $outline['nodes']);
        $this->assertCount(4, $outline['edges']);

        $firstNodeId = $outline['nodes'][0]['id'];
        $patched = $adapter->patch($file, $written['raw_content'], [
            ['op' => 'drawio_update_cell', 'cell_id' => $firstNodeId, 'label' => '员工发起申请'],
            ['op' => 'drawio_add_node', 'id' => 'notify', 'label' => '发送通知', 'shape' => 'rounded'],
            ['op' => 'drawio_add_edge', 'source' => $firstNodeId, 'target' => 'notify', 'label' => '抄送'],
        ]);

        $summary = $adapter->read($file, $patched['raw_content'], ['view' => 'summary']);
        $this->assertStringContainsString('员工发起申请', $summary['content']);
        $this->assertStringContainsString('发送通知', $summary['content']);
        $this->assertStringContainsString('抄送', $summary['content']);

        // 构造 draw.io 压缩态 <diagram> 验证解压读取
        $innerModel = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="压缩节点" vertex="1" parent="1"/></root></mxGraphModel>';
        $compressedPayload = base64_encode(gzdeflate(rawurlencode($innerModel)));
        $compressedXml = "<mxfile><diagram id=\"p1\" name=\"压缩页\">{$compressedPayload}</diagram></mxfile>";
        $this->assertStringContainsString('压缩节点', DrawioAdapter::extractPlainText($compressedXml));

        // 拒绝 script 注入
        $this->expectException(AiFileException::class);
        $adapter->write($file, '', 'drawio_xml', '<mxfile><script>alert(1)</script></mxfile>');
    }

    public function test_office_adapter_word_table_excel_patch_and_ppt_roundtrip(): void
    {
        $office = new OfficeAdapter();

        // 1. Word：Markdown（含标题与表格）生成 → OfficeAdapter 读 + TextExtractor 读表格
        $wordFile = new File();
        $wordFile->type = 'word';
        $wordFile->ext = 'docx';
        $wordMd = "# 项目周报\n\n本周推进顺利。\n\n| 模块 | 状态 |\n| --- | --- |\n| AI文件 | 已完成 |\n\n- 完成 P1 适配";
        $wordRes = $office->writeToTempFile($wordFile, null, 'markdown', $wordMd);
        $this->tempFiles[] = $wordRes['temp_path'];

        $wordRead = $office->read($wordFile, $wordRes['temp_path']);
        $this->assertStringContainsString('# 项目周报', $wordRead['content']);
        $this->assertStringContainsString('AI文件', $wordRead['content']);
        $this->assertStringContainsString('已完成', $wordRead['content']);

        $extractedWord = TextExtractor::extractFile($wordRes['temp_path']);
        $this->assertSame(1, $extractedWord['ret']);
        $this->assertStringContainsString('AI文件', (string) $extractedWord['data']);
        $this->assertStringContainsString('已完成', (string) $extractedWord['data']);

        // 2. Excel：JSON 创建 → 局部 Patch（改单元格 + 公式 + 追加行 + 新工作表）→ 读取校验
        $excelFile = new File();
        $excelFile->type = 'excel';
        $excelFile->ext = 'xlsx';
        $excelJson = json_encode([
            'sheets' => [[
                'name' => '排期',
                'rows' => [
                    ['任务', '工时', '加权'],
                    ['接口开发', 8, '=B2*1.5'],
                ],
            ]],
        ], JSON_UNESCAPED_UNICODE);

        $excelRes = $office->writeToTempFile($excelFile, null, 'json', (string) $excelJson);
        $this->tempFiles[] = $excelRes['temp_path'];

        $excelPatch = $office->patchToTempFile($excelFile, $excelRes['temp_path'], [
            ['op' => 'excel_set_cells', 'sheet' => '排期', 'cells' => ['B2' => 10]],
            ['op' => 'excel_append_rows', 'sheet' => '排期', 'rows' => [['单测补齐', 4, '=B3*1.5']]],
            ['op' => 'excel_add_sheet', 'name' => '汇总'],
        ]);
        $this->tempFiles[] = $excelPatch['temp_path'];

        $excelRead = $office->read($excelFile, $excelPatch['temp_path'], ['sheet' => '排期', 'include_formulas' => true]);
        $this->assertStringContainsString('15 (=B2*1.5)', $excelRead['content']);
        $this->assertStringContainsString('单测补齐', $excelRead['content']);
        $this->assertStringContainsString('6 (=B3*1.5)', $excelRead['content']);

        // 3. PPT：Markdown 分页生成 → 读取校验
        $pptFile = new File();
        $pptFile->type = 'ppt';
        $pptFile->ext = 'pptx';
        $pptMd = "# 第一页：背景\n- 痛点分析\n- 方案对比\n---\n# 第二页：落地计划\n- P0 与 P1 里程碑";
        $pptRes = $office->writeToTempFile($pptFile, null, 'markdown', $pptMd);
        $this->tempFiles[] = $pptRes['temp_path'];

        $pptRead = $office->read($pptFile, $pptRes['temp_path'], ['slide_from' => 1, 'slide_to' => 2]);
        $this->assertStringContainsString('第一页：背景', $pptRead['content']);
        $this->assertStringContainsString('P0 与 P1 里程碑', $pptRead['content']);
    }
}
