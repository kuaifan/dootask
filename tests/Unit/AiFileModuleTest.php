<?php

namespace Tests\Unit;

use App\Models\File;
use App\Module\AiFile\Adapters\DocumentAdapter;
use App\Module\AiFile\Adapters\TextAdapter;
use App\Module\AiFile\AiFileException;
use App\Module\AiFile\DocumentConverter;
use App\Module\AiFile\HtmlSanitizer;
use PHPUnit\Framework\TestCase;

class AiFileModuleTest extends TestCase
{
    public function test_html_sanitizer_strips_xss_and_normalizes_tinymce_schema(): void
    {
        $dirty = <<<'HTML'
<h2>标题</h2>
<script>alert(1)</script>
<p onclick="evil()">正文 <u>下划线</u> <a href="https://example.com" rel="nofollow" class="x">外链</a> <a href="javascript:alert(1)">危险链</a></p>
<table><tr><th>列1</th></tr><tr><td>值1</td></tr></table>
<pre><code class="language-php">echo 1;</code></pre>
<img src="https://example.com/a.png" onerror="evil()" original-width="800" original-height="600" />
HTML;

        $clean = HtmlSanitizer::sanitize($dirty);

        $this->assertStringNotContainsString('<script', $clean);
        $this->assertStringNotContainsString('onclick', $clean);
        $this->assertStringNotContainsString('onerror', $clean);
        $this->assertStringNotContainsString('javascript:', $clean);
        $this->assertStringContainsString('<span style="text-decoration: underline;">下划线</span>', $clean);
        $this->assertStringContainsString('<a href="https://example.com" target="_blank">外链</a>', $clean);
        $this->assertStringContainsString('<table border="1" style="border-collapse: collapse; width: 100%;">', $clean);
        $this->assertStringContainsString('<pre class="language-php"><code>echo 1;</code></pre>', $clean);
        $this->assertStringContainsString('original-width="800"', $clean);
    }

    public function test_markdown_and_html_roundtrip_preserves_tox_checklist(): void
    {
        $md = "# 计划\n\n- [x] 已完成项\n- [ ] 待办项\n\n```ts\nconst x = 1\n```";
        $html = DocumentConverter::markdownToHtml($md);

        $this->assertStringContainsString('<ul class="tox-checklist">', $html);
        $this->assertStringContainsString('<li class="tox-checklist--checked">', $html);
        $this->assertStringContainsString('<pre class="language-ts"><code>', $html);

        $back = DocumentConverter::htmlToMarkdown($html);
        $this->assertStringContainsString('[x]', $back['markdown']);
        $this->assertStringContainsString('[ ]', $back['markdown']);
        $this->assertStringContainsString('已完成项', $back['markdown']);
        $this->assertStringContainsString('待办项', $back['markdown']);
    }

    public function test_document_adapter_markdown_outline_read_and_patch(): void
    {
        $file = new File();
        $file->type = 'document';
        $file->ext = 'md';

        $adapter = new DocumentAdapter();
        $md = "# 背景\n第一段\n\n## 方案\n旧描述\n\n## 风险\n暂无";

        $outline = $adapter->outline($file, $md, ['depth' => 3]);
        $this->assertCount(3, $outline['headings']);
        $this->assertSame('方案', $outline['headings'][1]['text']);

        // 按章节读取
        $sec = $adapter->read($file, $md, ['section_id' => 'h2']);
        $this->assertStringContainsString('## 方案', $sec['content']);
        $this->assertStringContainsString('旧描述', $sec['content']);
        $this->assertStringNotContainsString('## 风险', $sec['content']);

        // 局部替换 + 标题后插入
        $patched = $adapter->patch($file, $md, [
            ['op' => 'replace', 'old_text' => '旧描述', 'new_text' => '新架构方案'],
            ['op' => 'insert_after_heading', 'heading' => '风险', 'content' => '- 并发冲突风险'],
        ]);

        $this->assertSame(2, $patched['applied_ops']);
        $this->assertStringContainsString('新架构方案', $patched['raw_content']);
        $this->assertStringContainsString('- 并发冲突风险', $patched['raw_content']);
        $this->assertGreaterThan(0, $patched['diff']['added_lines']);
    }

    public function test_document_adapter_rich_html_preserves_unrelated_styles_on_patch(): void
    {
        $file = new File();
        $file->type = 'document';
        $file->ext = 'text';

        $adapter = new DocumentAdapter();
        $html = '<h2>第一章</h2><p><span style="color: #ff0000;">保留红色重点</span></p><h2>第二章</h2><p>原始段落</p>';

        $patched = $adapter->patch($file, $html, [
            ['op' => 'insert_after_heading', 'heading' => '第二章', 'content' => "- [x] 核对清单\n- [ ] 待确认"],
            ['op' => 'replace', 'old_text' => '原始段落', 'new_text' => '更新后的段落'],
        ]);

        // 未触碰章节的富文本颜色必须完整保留
        $this->assertStringContainsString('color: #ff0000;', $patched['raw_content']);
        $this->assertStringContainsString('<ul class="tox-checklist">', $patched['raw_content']);
        $this->assertStringContainsString('更新后的段落', $patched['raw_content']);
    }

    public function test_document_adapter_rejects_ambiguous_replace(): void
    {
        $file = new File();
        $file->type = 'document';
        $file->ext = 'md';

        $adapter = new DocumentAdapter();
        $this->expectException(AiFileException::class);
        try {
            $adapter->patch($file, "foo\nbar\nfoo", [
                ['op' => 'replace', 'old_text' => 'foo', 'new_text' => 'baz'],
            ]);
        } catch (AiFileException $e) {
            $this->assertSame(AiFileException::PATCH_NOT_MATCHED, $e->getErrorCode());
            throw $e;
        }
    }

    public function test_text_adapter_symbols_line_read_and_replace_lines(): void
    {
        $file = new File();
        $file->type = 'code';
        $file->ext = 'ts';

        $adapter = new TextAdapter();
        $code = "export function alpha() {\n    return 1\n}\n\nexport class Beta {\n    run() {}\n}";

        $outline = $adapter->outline($file, $code);
        $this->assertSame(7, $outline['total_lines']);
        $this->assertSame('alpha', $outline['symbols'][0]['name']);
        $this->assertSame('Beta', $outline['symbols'][1]['name']);

        $slice = $adapter->read($file, $code, ['start_line' => 1, 'end_line' => 3]);
        $this->assertSame("export function alpha() {\n    return 1\n}", $slice['content']);
        $this->assertTrue($slice['range']['has_more']);

        $patched = $adapter->patch($file, $code, [
            ['op' => 'replace_lines', 'start_line' => 2, 'end_line' => 2, 'new_text' => '    return 42'],
        ]);
        $this->assertStringContainsString('return 42', $patched['raw_content']);
    }
}
