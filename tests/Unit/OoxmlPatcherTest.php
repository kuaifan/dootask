<?php

namespace Tests\Unit;

use App\Models\File;
use App\Module\AiFile\Adapters\OfficeAdapter;
use App\Module\AiFile\Adapters\OoxmlPatcher;
use App\Module\AiFile\AiFileException;
use Tests\TestCase;
use ZipArchive;

class OoxmlPatcherTest extends TestCase
{
    public function testWordCrossRunReplacePreservesFormattingAndHeaderScope(): void
    {
        $src = tempnam(sys_get_temp_dir(), 'ooxml_w_src_') . '.docx';
        $dst = tempnam(sys_get_temp_dir(), 'ooxml_w_dst_') . '.docx';

        $docXml = <<<'XML'
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:r><w:rPr><w:b/><w:color w:val="FF0000"/></w:rPr><w:t>违约金</w:t></w:r>
      <w:r><w:rPr><w:i/></w:rPr><w:t>比例为</w:t></w:r>
      <w:r><w:t>3%，逾期按日计算。</w:t></w:r>
    </w:p>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
  </w:body>
</w:document>
XML;
        $headerXml = <<<'XML'
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p><w:r><w:t>机密文件 v1.0</w:t></w:r></w:p>
</w:hdr>
XML;

        $zip = new ZipArchive();
        $this->assertTrue($zip->open($src, ZipArchive::CREATE | ZipArchive::OVERWRITE));
        $zip->addFromString('word/document.xml', $docXml);
        $zip->addFromString('word/header1.xml', $headerXml);
        $zip->close();

        try {
            $patcher = new OoxmlPatcher();
            $res = $patcher->patchWord($src, $dst, [
                ['op' => 'word_replace', 'old_text' => '违约金比例为3%', 'new_text' => '违约金比例为5%'],
                ['op' => 'word_replace', 'old_text' => 'v1.0', 'new_text' => 'v2.0', 'scope' => 'all'],
                ['op' => 'word_append_paragraph', 'text' => '补充条款：双方签字生效。', 'style' => 'heading2'],
            ]);
            $this->assertSame(3, $res['applied_ops']);

            $outZip = new ZipArchive();
            $this->assertTrue($outZip->open($dst));
            $outDoc = (string) $outZip->getFromName('word/document.xml');
            $outHeader = (string) $outZip->getFromName('word/header1.xml');
            $outZip->close();

            // 跨 Run 替换生效，且首 Run 的粗体+红色样式 100% 保留，且后续尾文字保留
            $this->assertStringContainsString('违约金比例为5%', $outDoc);
            $this->assertStringContainsString('，逾期按日计算。', $outDoc);
            $this->assertStringContainsString('<w:color w:val="FF0000"/>', $outDoc);
            $this->assertStringContainsString('<w:b/>', $outDoc);
            // 追加段落位于 <w:sectPr> 之前
            $this->assertLessThan(strpos($outDoc, '<w:sectPr'), strpos($outDoc, '补充条款：双方签字生效。'));
            // 页眉在 scope=all 下更新
            $this->assertStringContainsString('机密文件 v2.0', $outHeader);
        } finally {
            @unlink($src);
            @unlink($dst);
        }
    }

    public function testOfficeAdapterWordAndPptPatchRoundtrip(): void
    {
        $adapter = new OfficeAdapter();

        // 1. Word（带表格）生成 -> 局部 patch 改表格单元格 -> 结构化读回
        $wordFile = new File();
        $wordFile->id = 901;
        $wordFile->type = 'word';
        $wordFile->ext = 'docx';
        $wordFile->size = 1024;
        $this->assertContains('patch', $adapter->capabilities($wordFile, 1));

        $wCreated = $adapter->writeToTempFile($wordFile, null, 'markdown', "# 合同要点\n\n| 条款 | 金额 |\n|---|---|\n| 服务费 | 10万元 |");
        $wPatched = null;
        try {
            $wPatched = $adapter->patchToTempFile($wordFile, $wCreated['temp_path'], [
                ['op' => 'word_replace', 'old_text' => '10万元', 'new_text' => '15万元'],
            ]);
            $this->assertStringContainsString('15万元', $wPatched['plain_text']);
            $this->assertStringNotContainsString('10万元', $wPatched['plain_text']);
            $this->assertStringContainsString('服务费', $wPatched['plain_text']);
        } finally {
            @unlink($wCreated['temp_path']);
            if ($wPatched) {
                @unlink($wPatched['temp_path']);
            }
        }

        // 2. PPT 2页生成 -> 指定第 2 页局部替换 -> 读回验证第 1 页不变、第 2 页已更新
        $pptFile = new File();
        $pptFile->id = 902;
        $pptFile->type = 'ppt';
        $pptFile->ext = 'pptx';
        $pptFile->size = 1024;
        $this->assertContains('patch', $adapter->capabilities($pptFile, 1));

        $pCreated = $adapter->writeToTempFile($pptFile, null, 'markdown', "# 第一页\n- 状态：待定\n\n---\n\n# 第二页\n- 状态：待定");
        $pPatched = null;
        try {
            // 不指定 slide 且出现 2 处应报 patch_not_matched
            try {
                $adapter->patchToTempFile($pptFile, $pCreated['temp_path'], [
                    ['op' => 'ppt_replace', 'old_text' => '待定', 'new_text' => '已确认'],
                ]);
                $this->fail('多处匹配未指定 slide/occurrence/replace_all 应抛异常');
            } catch (AiFileException $e) {
                $this->assertSame(AiFileException::PATCH_NOT_MATCHED, $e->getErrorCode());
            }

            // 仅改第 2 页
            $pPatched = $adapter->patchToTempFile($pptFile, $pCreated['temp_path'], [
                ['op' => 'ppt_replace', 'slide' => 2, 'old_text' => '待定', 'new_text' => '已确认'],
            ]);
            $read1 = $adapter->read($pptFile, $pPatched['temp_path'], ['slide_from' => 1, 'slide_to' => 1]);
            $read2 = $adapter->read($pptFile, $pPatched['temp_path'], ['slide_from' => 2, 'slide_to' => 2]);
            $this->assertStringContainsString('待定', (string) $read1['content']);
            $this->assertStringContainsString('已确认', (string) $read2['content']);
        } finally {
            @unlink($pCreated['temp_path']);
            if ($pPatched) {
                @unlink($pPatched['temp_path']);
            }
        }
    }
}
