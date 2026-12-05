<?php

namespace App\Module\AiFile\Adapters;

use App\Models\File;
use App\Module\AiFile\AiFileException;
use App\Module\AiFile\DocumentConverter;
use App\Module\AiFile\HtmlSanitizer;

/**
 * 文本类文档适配器：覆盖 document（ext=md 的 Markdown 文档与 ext=text 的 TinyMCE/Tiptap 富文本）
 */
class DocumentAdapter implements FileAdapterInterface
{
    public const MAX_CONTENT_BYTES = 2 * 1024 * 1024; // 2MB
    private const DEFAULT_READ_LINES = 300;
    private const MAX_READ_CHARS = 50000;
    private const MAX_OPS = 30;

    public function capabilities(File $file, int $permission): array
    {
        return $permission >= 1
            ? ['read', 'patch', 'write', 'rollback']
            : ['read'];
    }

    public function outline(File $file, string $rawContent, array $options = []): array
    {
        $depth = max(1, min(6, intval($options['depth'] ?? 3)));
        $warnings = [];
        if ($this->isMarkdown($file)) {
            $md = $rawContent;
        } else {
            $converted = DocumentConverter::htmlToMarkdown($rawContent);
            $md = $converted['markdown'];
            $warnings = $converted['warnings'];
        }

        $outline = DocumentConverter::extractMarkdownOutline($md, $depth);
        return [
            'format' => $this->isMarkdown($file) ? 'markdown' : 'html',
            'headings' => $outline['headings'],
            'stats' => $outline['stats'],
            'warnings' => $warnings,
        ];
    }

    public function read(File $file, string $rawContent, array $options = []): array
    {
        $isMd = $this->isMarkdown($file);
        $requestedView = strtolower(trim((string) ($options['view'] ?? 'default')));
        $warnings = [];

        if ($isMd) {
            if (!in_array($requestedView, ['default', 'markdown', 'raw'], true)) {
                throw new AiFileException(AiFileException::FORMAT_INVALID, "Markdown 文档不支持 view={$requestedView}");
            }
            $view = 'markdown';
            $text = $rawContent;
        } else {
            if (!in_array($requestedView, ['default', 'markdown', 'html', 'raw'], true)) {
                throw new AiFileException(AiFileException::FORMAT_INVALID, "富文本文档不支持 view={$requestedView}");
            }
            if ($requestedView === 'html' || $requestedView === 'raw') {
                $view = 'html';
                $text = $rawContent;
            } else {
                $view = 'markdown';
                $converted = DocumentConverter::htmlToMarkdown($rawContent);
                $text = $converted['markdown'];
                $warnings = $converted['warnings'];
            }
        }

        // 按章节 ID 读取（基于 Markdown 标题索引）
        $sectionId = trim((string) ($options['section_id'] ?? ''));
        if ($sectionId !== '' && $view === 'markdown') {
            $outline = DocumentConverter::extractMarkdownOutline($text, 6);
            $target = null;
            foreach ($outline['headings'] as $heading) {
                if ($heading['id'] === $sectionId) {
                    $target = $heading;
                    break;
                }
            }
            if (!$target) {
                throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "未找到章节 {$sectionId}");
            }
            $options['start_line'] = $target['line_start'];
            $options['end_line'] = $target['line_end'];
        }

        // 按字符分页（显式传了 offset 或 limit 时启用）
        if (isset($options['offset']) || isset($options['limit'])) {
            $offset = max(0, intval($options['offset'] ?? 0));
            $limit = max(1, min(self::MAX_READ_CHARS, intval($options['limit'] ?? self::MAX_READ_CHARS)));
            $totalChars = mb_strlen($text);
            $slice = $offset >= $totalChars ? '' : mb_substr($text, $offset, $limit);
            return [
                'view' => $view,
                'range' => [
                    'offset' => $offset,
                    'limit' => $limit,
                    'total_chars' => $totalChars,
                    'has_more' => ($offset + mb_strlen($slice)) < $totalChars,
                ],
                'content' => $slice,
                'warnings' => $warnings,
            ];
        }

        // 默认按行切片读取
        $lines = DocumentConverter::splitLines($text);
        $totalLines = count($lines);
        $startLine = max(1, intval($options['start_line'] ?? 1));
        $endLine = intval($options['end_line'] ?? ($startLine + self::DEFAULT_READ_LINES - 1));
        $endLine = max($startLine, min($totalLines, $endLine));

        if ($totalLines === 0 || $startLine > $totalLines) {
            $sliceText = '';
            $actualEnd = min($totalLines, $endLine);
        } else {
            $sliceLines = array_slice($lines, $startLine - 1, $endLine - $startLine + 1);
            $sliceText = implode("\n", $sliceLines);
            if (mb_strlen($sliceText) > self::MAX_READ_CHARS) {
                $sliceText = mb_substr($sliceText, 0, self::MAX_READ_CHARS);
                $warnings[] = '单次读取内容超过 50000 字符上限，已截断；请缩小 start_line/end_line 范围继续读取。';
            }
            $actualEnd = $endLine;
        }

        return [
            'view' => $view,
            'range' => [
                'start_line' => $totalLines === 0 ? 0 : $startLine,
                'end_line' => $actualEnd,
                'total_lines' => $totalLines,
                'has_more' => $actualEnd < $totalLines,
            ],
            'content' => $sliceText,
            'warnings' => $warnings,
        ];
    }

    public function patch(File $file, string $rawContent, array $operations): array
    {
        if (empty($operations)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'operations 不能为空');
        }
        if (count($operations) > self::MAX_OPS) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '单次最多支持 ' . self::MAX_OPS . ' 条 patch 操作');
        }

        $isMd = $this->isMarkdown($file);
        $warnings = [];
        $current = $rawContent;

        if ($isMd) {
            foreach ($operations as $idx => $op) {
                $current = $this->applyMarkdownOp($current, $op, $idx);
            }
            $this->assertSizeLimit($current);
            $diff = DocumentConverter::unifiedDiff($rawContent, $current);
            return [
                'raw_content' => $current,
                'plain_text' => strip_tags($current),
                'applied_ops' => count($operations),
                'diff' => $diff,
                'warnings' => $warnings,
            ];
        }

        // 富文本（ext=text）：优先在原始 HTML 上做精确局部操作以最大程度保真富文本样式；
        // 仅当 replace 按 Markdown 视图定位时自动降级到 Markdown 视图再转回净化 HTML。
        $beforeMd = DocumentConverter::htmlToMarkdown($rawContent)['markdown'];
        foreach ($operations as $idx => $op) {
            $result = $this->applyHtmlOp($current, $op, $idx);
            $current = $result['html'];
            $warnings = array_merge($warnings, $result['warnings']);
        }
        $current = HtmlSanitizer::sanitize($current);
        $this->assertSizeLimit($current);
        $afterMd = DocumentConverter::htmlToMarkdown($current)['markdown'];
        $diff = DocumentConverter::unifiedDiff($beforeMd, $afterMd);

        return [
            'raw_content' => $current,
            'plain_text' => strip_tags($current),
            'applied_ops' => count($operations),
            'diff' => $diff,
            'warnings' => array_values(array_unique($warnings)),
        ];
    }

    public function write(File $file, string $rawContent, string $inputFormat, string $newContent): array
    {
        $format = strtolower(trim($inputFormat));
        $warnings = [];

        if ($this->isMarkdown($file)) {
            if (!in_array($format, ['markdown', 'raw', 'md'], true)) {
                throw new AiFileException(AiFileException::FORMAT_INVALID, "Markdown 文件仅支持 markdown/raw 格式写入，收到 {$inputFormat}");
            }
            $final = $newContent;
            $this->assertSizeLimit($final);
            $diff = DocumentConverter::unifiedDiff($rawContent, $final);
            return [
                'raw_content' => $final,
                'plain_text' => strip_tags($final),
                'diff' => $diff,
                'warnings' => $warnings,
            ];
        }

        // 富文本（ext=text）
        if ($format === 'markdown' || $format === 'md') {
            $final = DocumentConverter::markdownToHtml($newContent);
        } elseif ($format === 'html' || $format === 'raw') {
            $final = HtmlSanitizer::sanitize($newContent);
        } else {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "富文本文件仅支持 markdown/html 格式写入，收到 {$inputFormat}");
        }

        $this->assertSizeLimit($final);
        $beforeMd = DocumentConverter::htmlToMarkdown($rawContent)['markdown'];
        $afterMd = DocumentConverter::htmlToMarkdown($final)['markdown'];
        $diff = DocumentConverter::unifiedDiff($beforeMd, $afterMd);

        return [
            'raw_content' => $final,
            'plain_text' => strip_tags($final),
            'diff' => $diff,
            'warnings' => $warnings,
        ];
    }

    private function isMarkdown(File $file): bool
    {
        return strtolower((string) $file->ext) === 'md';
    }

    /**
     * @param array<string, mixed> $op
     */
    private function applyMarkdownOp(string $text, array $op, int $index): string
    {
        $type = strtolower(trim((string) ($op['op'] ?? '')));
        switch ($type) {
            case 'replace':
                $old = (string) ($op['old_text'] ?? '');
                $new = (string) ($op['new_text'] ?? '');
                return $this->replaceUnique($text, $old, $new, $index);

            case 'replace_lines':
                $start = intval($op['start_line'] ?? 0);
                $end = intval($op['end_line'] ?? 0);
                $new = (string) ($op['new_text'] ?? '');
                return $this->replaceLineRange($text, $start, $end, $new, $index);

            case 'insert_after_heading':
                $heading = trim((string) ($op['heading'] ?? ''));
                $content = (string) ($op['content'] ?? '');
                return $this->insertAfterMarkdownHeading($text, $heading, $content, $index);

            case 'append':
                $content = (string) ($op['content'] ?? '');
                if ($content === '') {
                    return $text;
                }
                return trim($text) === '' ? $content : rtrim($text, "\n") . "\n\n" . ltrim($content, "\n");

            default:
                throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$index} 条操作不支持 op={$type}");
        }
    }

    /**
     * @param array<string, mixed> $op
     * @return array{html: string, warnings: string[]}
     */
    private function applyHtmlOp(string $html, array $op, int $index): array
    {
        $type = strtolower(trim((string) ($op['op'] ?? '')));
        $inputFormat = strtolower(trim((string) ($op['input_format'] ?? 'markdown')));
        $warnings = [];

        switch ($type) {
            case 'append':
                $content = (string) ($op['content'] ?? '');
                $fragment = $inputFormat === 'html'
                    ? HtmlSanitizer::sanitize($content)
                    : DocumentConverter::markdownToHtml($content);
                return ['html' => trim($html) === '' ? $fragment : $html . "\n" . $fragment, 'warnings' => []];

            case 'insert_after_heading':
                $heading = trim((string) ($op['heading'] ?? ''));
                if ($heading === '') {
                    throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$index} 条操作缺少 heading");
                }
                $content = (string) ($op['content'] ?? '');
                $fragment = $inputFormat === 'html'
                    ? HtmlSanitizer::sanitize($content)
                    : DocumentConverter::markdownToHtml($content);

                $pattern = '/(<h([1-6])\b[^>]*>.*?<\/h\2>)/is';
                if (preg_match_all($pattern, $html, $matches, PREG_OFFSET_CAPTURE)) {
                    $hits = [];
                    foreach ($matches[0] as $i => $m) {
                        $plainTitle = trim(html_entity_decode(strip_tags($m[0]), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
                        if ($plainTitle === $heading) {
                            $hits[] = ['offset' => $m[1], 'len' => strlen($m[0]), 'level' => intval($matches[2][$i][0])];
                        }
                    }
                    if (count($hits) === 1) {
                        $insertPos = $hits[0]['offset'] + $hits[0]['len'];
                        $updated = substr($html, 0, $insertPos) . "\n" . $fragment . substr($html, $insertPos);
                        return ['html' => $updated, 'warnings' => []];
                    }
                    if (count($hits) > 1) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "标题「{$heading}」命中多处，无法唯一定位", ['op_index' => $index, 'match_count' => count($hits)]);
                    }
                }
                throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "未找到标题「{$heading}」", ['op_index' => $index, 'match_count' => 0]);

            case 'replace':
                $old = (string) ($op['old_text'] ?? '');
                $new = (string) ($op['new_text'] ?? '');
                if ($old === '') {
                    throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$index} 条 replace 操作缺少 old_text");
                }
                if ($inputFormat === 'html') {
                    return ['html' => $this->replaceUnique($html, $old, $new, $index), 'warnings' => []];
                }
                // 先试原始 HTML 直接命中（如局部纯文本句子，尽量保留其余部分富文本样式）
                $directCount = substr_count($html, $old);
                if ($directCount === 1) {
                    $replacement = $this->markdownReplacementForInlineOrBlock($old, $new);
                    $pos = strpos($html, $old);
                    if ($pos !== false) {
                        return [
                            'html' => substr($html, 0, $pos) . $replacement . substr($html, $pos + strlen($old)),
                            'warnings' => [],
                        ];
                    }
                }
                // 回退到 Markdown 视图匹配替换后再转回兼容 HTML
                $converted = DocumentConverter::htmlToMarkdown($html);
                $updatedMd = $this->replaceUnique($converted['markdown'], $old, $new, $index);
                $warnings = $converted['warnings'];
                return ['html' => DocumentConverter::markdownToHtml($updatedMd), 'warnings' => $warnings];

            case 'replace_lines':
                if ($inputFormat === 'html') {
                    $start = intval($op['start_line'] ?? 0);
                    $end = intval($op['end_line'] ?? 0);
                    return ['html' => $this->replaceLineRange($html, $start, $end, (string) ($op['new_text'] ?? ''), $index), 'warnings' => []];
                }
                $converted = DocumentConverter::htmlToMarkdown($html);
                $updatedMd = $this->replaceLineRange(
                    $converted['markdown'],
                    intval($op['start_line'] ?? 0),
                    intval($op['end_line'] ?? 0),
                    (string) ($op['new_text'] ?? ''),
                    $index
                );
                return ['html' => DocumentConverter::markdownToHtml($updatedMd), 'warnings' => $converted['warnings']];

            default:
                throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$index} 条操作不支持 op={$type}");
        }
    }

    private function markdownReplacementForInlineOrBlock(string $old, string $new): string
    {
        // 如果 old 本身不含块级 HTML 标签且 new 是单行普通文本，避免给行内句子外再套一层 <p>
        if (!preg_match('/<\s*(p|div|h[1-6]|ul|ol|li|table|blockquote|pre)\b/i', $old)
            && !str_contains($new, "\n")
            && !preg_match('/^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```)/', $new)) {
            $html = DocumentConverter::markdownToHtml($new);
            if (preg_match('/^<p>(.*)<\/p>$/s', $html, $m)) {
                return $m[1];
            }
            return $html;
        }
        return DocumentConverter::markdownToHtml($new);
    }

    private function replaceUnique(string $source, string $old, string $new, int $index): string
    {
        if ($old === '') {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$index} 条 replace 操作缺少 old_text");
        }
        $normalizedSource = str_replace(["\r\n", "\r"], "\n", $source);
        $normalizedOld = str_replace(["\r\n", "\r"], "\n", $old);
        $normalizedNew = str_replace(["\r\n", "\r"], "\n", $new);

        $count = substr_count($normalizedSource, $normalizedOld);
        if ($count === 0) {
            throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$index} 条 replace 未匹配到目标文本", ['op_index' => $index, 'match_count' => 0]);
        }
        if ($count > 1) {
            throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$index} 条 replace 命中了 {$count} 处，请增加上下文以唯一定位", ['op_index' => $index, 'match_count' => $count]);
        }

        $pos = strpos($normalizedSource, $normalizedOld);
        return substr($normalizedSource, 0, (int) $pos) . $normalizedNew . substr($normalizedSource, (int) $pos + strlen($normalizedOld));
    }

    private function replaceLineRange(string $source, int $start, int $end, string $newText, int $index): string
    {
        $lines = DocumentConverter::splitLines($source);
        $total = count($lines);
        if ($start < 1 || $end < $start || $end > max(1, $total)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$index} 条 replace_lines 行号范围无效（{$start}..{$end}，总行数 {$total}）");
        }
        $replacement = $newText === '' ? [] : DocumentConverter::splitLines($newText);
        if ($total === 0) {
            return implode("\n", $replacement);
        }
        array_splice($lines, $start - 1, $end - $start + 1, $replacement);
        return implode("\n", $lines);
    }

    private function insertAfterMarkdownHeading(string $text, string $heading, string $content, int $index): string
    {
        if ($heading === '') {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$index} 条操作缺少 heading");
        }
        $outline = DocumentConverter::extractMarkdownOutline($text, 6);
        $hits = array_values(array_filter($outline['headings'], fn (array $h) => $h['text'] === $heading));
        if (count($hits) === 0) {
            throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "未找到标题「{$heading}」", ['op_index' => $index, 'match_count' => 0]);
        }
        if (count($hits) > 1) {
            throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "标题「{$heading}」命中多处，无法唯一定位", ['op_index' => $index, 'match_count' => count($hits)]);
        }

        $lines = DocumentConverter::splitLines($text);
        $insertAfter = $hits[0]['line_start']; // 1-based，紧跟标题行后插入
        $addition = array_merge([''], DocumentConverter::splitLines($content));
        array_splice($lines, $insertAfter, 0, $addition);
        return implode("\n", $lines);
    }

    private function assertSizeLimit(string $content): void
    {
        if (strlen($content) > self::MAX_CONTENT_BYTES) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '写入内容超过 2MB 大小限制');
        }
    }
}
