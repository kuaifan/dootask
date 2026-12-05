<?php

namespace App\Module\AiFile;

use League\CommonMark\GithubFlavoredMarkdownConverter;
use League\HTMLToMarkdown\HtmlConverter;

/**
 * 文档转换、大纲提取与行级 Diff 工具
 */
class DocumentConverter
{
    private const MAX_DIFF_LINES = 200;

    /**
     * 富文本 HTML → AI 友好的 Markdown 视图（保留清单、代码块语言、图片链接）
     *
     * @return array{markdown: string, warnings: string[]}
     */
    public static function htmlToMarkdown(string $html): array
    {
        $warnings = [];
        if (trim($html) === '') {
            return ['markdown' => '', 'warnings' => []];
        }

        if (preg_match('/style="[^"]*(color|background-color|text-align|padding-left)/i', $html)) {
            $warnings[] = '文档包含文字颜色、对齐或缩进等富文本样式，使用 Markdown 视图重写可能丢失精细样式；如需完全保留请使用 view=html 进行局部修改。';
        }
        if (preg_match('/<video\b/i', $html)) {
            $warnings[] = '文档包含视频元素，Markdown 视图不会完整保留视频标签，如需保留请使用 view=html 局部修改。';
        }

        // 预处理 TinyMCE 清单与代码块，避免丢失勾选状态与语言标识
        $prepared = self::prepareHtmlForMarkdown($html);

        $converter = new HtmlConverter([
            'strip_tags' => false,
            'hard_break' => true,
            'header_style' => 'atx',
            'italic_style' => '*',
            'bold_style' => '**',
        ]);
        $markdown = trim($converter->convert($prepared));

        // 还原清单占位标记
        $markdown = str_replace(['DOOCHECKLISTDONE ', 'DOOCHECKLISTTODO '], ['[x] ', '[ ] '], $markdown);
        $markdown = str_replace(['DOOCHECKLISTDONE', 'DOOCHECKLISTTODO'], ['[x] ', '[ ] '], $markdown);

        return [
            'markdown' => $markdown,
            'warnings' => $warnings,
        ];
    }

    /**
     * Markdown → 兼容 TinyMCE 与 Tiptap schema.ts 的净化 HTML
     */
    public static function markdownToHtml(string $markdown): string
    {
        if (trim($markdown) === '') {
            return '';
        }

        $converter = new GithubFlavoredMarkdownConverter([
            'html_input' => 'allow',
            'allow_unsafe_links' => false,
        ]);
        $rawHtml = (string) $converter->convert($markdown);
        return HtmlSanitizer::sanitize($rawHtml);
    }

    /**
     * 提取 Markdown 标题大纲与基础统计
     *
     * @return array{headings: array<int, array<string, mixed>>, stats: array<string, int>}
     */
    public static function extractMarkdownOutline(string $markdown, int $maxDepth = 6): array
    {
        $lines = self::splitLines($markdown);
        $totalLines = count($lines);
        $headings = [];
        $inCodeFence = false;
        $seq = 0;

        foreach ($lines as $idx => $line) {
            if (preg_match('/^\s*(`{3,}|~{3,})/', $line)) {
                $inCodeFence = !$inCodeFence;
                continue;
            }
            if ($inCodeFence) {
                continue;
            }
            if (preg_match('/^(#{1,6})\s+(.+?)\s*#*$/', $line, $m)) {
                $level = strlen($m[1]);
                if ($level <= $maxDepth) {
                    $seq++;
                    $headings[] = [
                        'id' => 'h' . $seq,
                        'level' => $level,
                        'text' => trim($m[2]),
                        'line_start' => $idx + 1,
                        'line_end' => $totalLines,
                    ];
                }
            }
        }

        // 计算每个章节的结束行（直到下一个同级或更高级标题前一行）
        $count = count($headings);
        for ($i = 0; $i < $count; $i++) {
            for ($j = $i + 1; $j < $count; $j++) {
                if ($headings[$j]['level'] <= $headings[$i]['level']) {
                    $headings[$i]['line_end'] = $headings[$j]['line_start'] - 1;
                    break;
                }
            }
        }

        $paragraphs = 0;
        $inPara = false;
        foreach ($lines as $line) {
            if (trim($line) === '') {
                $inPara = false;
            } elseif (!$inPara) {
                $paragraphs++;
                $inPara = true;
            }
        }

        preg_match_all('/!\[[^\]]*\]\([^)]+\)|<img\b/i', $markdown, $imgMatches);
        preg_match_all('/^\|.+\|\s*$/m', $markdown, $tableMatches);

        return [
            'headings' => $headings,
            'stats' => [
                'chars' => mb_strlen($markdown),
                'lines' => $totalLines,
                'paragraphs' => $paragraphs,
                'tables' => empty($tableMatches[0]) ? 0 : 1,
                'images' => count($imgMatches[0]),
            ],
        ];
    }

    /**
     * 按行分割（统一 CRLF → LF）
     *
     * @return string[]
     */
    public static function splitLines(string $text): array
    {
        if ($text === '') {
            return [];
        }
        return explode("\n", str_replace(["\r\n", "\r"], "\n", $text));
    }

    /**
     * 轻量行级 Diff（供 patch/write 预演与卡片展示）
     *
     * @return array{added_lines: int, removed_lines: int, unified: string, truncated: bool}
     */
    public static function unifiedDiff(string $before, string $after, int $context = 2): array
    {
        $a = self::splitLines($before);
        $b = self::splitLines($after);
        $n = count($a);
        $m = count($b);

        // 极大文件退化为首尾不同区间摘要，避免 O(N*M) 内存暴涨
        if ($n * $m > 400000) {
            return self::fastRangeDiff($a, $b, $context);
        }

        // 标准 LCS 回溯
        $dp = array_fill(0, $n + 1, array_fill(0, $m + 1, 0));
        for ($i = $n - 1; $i >= 0; $i--) {
            for ($j = $m - 1; $j >= 0; $j--) {
                if ($a[$i] === $b[$j]) {
                    $dp[$i][$j] = $dp[$i + 1][$j + 1] + 1;
                } else {
                    $dp[$i][$j] = max($dp[$i + 1][$j], $dp[$i][$j + 1]);
                }
            }
        }

        $ops = [];
        $i = 0;
        $j = 0;
        $added = 0;
        $removed = 0;
        while ($i < $n && $j < $m) {
            if ($a[$i] === $b[$j]) {
                $ops[] = [' ', $a[$i], $i + 1, $j + 1];
                $i++;
                $j++;
            } elseif ($dp[$i + 1][$j] >= $dp[$i][$j + 1]) {
                $ops[] = ['-', $a[$i], $i + 1, $j + 1];
                $removed++;
                $i++;
            } else {
                $ops[] = ['+', $b[$j], $i + 1, $j + 1];
                $added++;
                $j++;
            }
        }
        while ($i < $n) {
            $ops[] = ['-', $a[$i], $i + 1, $j + 1];
            $removed++;
            $i++;
        }
        while ($j < $m) {
            $ops[] = ['+', $b[$j], $i + 1, $j + 1];
            $added++;
            $j++;
        }

        return self::formatUnifiedOps($ops, $added, $removed, $context);
    }

    /**
     * @param string[] $a
     * @param string[] $b
     * @return array{added_lines: int, removed_lines: int, unified: string, truncated: bool}
     */
    private static function fastRangeDiff(array $a, array $b, int $context): array
    {
        $n = count($a);
        $m = count($b);
        $prefix = 0;
        while ($prefix < $n && $prefix < $m && $a[$prefix] === $b[$prefix]) {
            $prefix++;
        }
        $suffix = 0;
        while ($suffix < ($n - $prefix) && $suffix < ($m - $prefix) && $a[$n - 1 - $suffix] === $b[$m - 1 - $suffix]) {
            $suffix++;
        }

        $removed = $n - $prefix - $suffix;
        $added = $m - $prefix - $suffix;
        if ($removed === 0 && $added === 0) {
            return ['added_lines' => 0, 'removed_lines' => 0, 'unified' => '', 'truncated' => false];
        }

        $lines = [sprintf('@@ -%d,%d +%d,%d @@', $prefix + 1, $removed, $prefix + 1, $added)];
        $ctxStart = max(0, $prefix - $context);
        for ($i = $ctxStart; $i < $prefix; $i++) {
            $lines[] = ' ' . $a[$i];
        }
        for ($i = $prefix; $i < $n - $suffix; $i++) {
            $lines[] = '-' . $a[$i];
        }
        for ($j = $prefix; $j < $m - $suffix; $j++) {
            $lines[] = '+' . $b[$j];
        }
        $ctxEnd = min($n, $n - $suffix + $context);
        for ($i = $n - $suffix; $i < $ctxEnd; $i++) {
            $lines[] = ' ' . $a[$i];
        }

        $truncated = count($lines) > self::MAX_DIFF_LINES;
        if ($truncated) {
            $lines = array_slice($lines, 0, self::MAX_DIFF_LINES);
            $lines[] = '... (diff truncated)';
        }

        return [
            'added_lines' => $added,
            'removed_lines' => $removed,
            'unified' => implode("\n", $lines),
            'truncated' => $truncated,
        ];
    }

    /**
     * @param array<int, array{0: string, 1: string, 2: int, 3: int}> $ops
     * @return array{added_lines: int, removed_lines: int, unified: string, truncated: bool}
     */
    private static function formatUnifiedOps(array $ops, int $added, int $removed, int $context): array
    {
        if ($added === 0 && $removed === 0) {
            return ['added_lines' => 0, 'removed_lines' => 0, 'unified' => '', 'truncated' => false];
        }

        $total = count($ops);
        $keep = array_fill(0, $total, false);
        for ($k = 0; $k < $total; $k++) {
            if ($ops[$k][0] !== ' ') {
                $from = max(0, $k - $context);
                $to = min($total - 1, $k + $context);
                for ($c = $from; $c <= $to; $c++) {
                    $keep[$c] = true;
                }
            }
        }

        $lines = [];
        $k = 0;
        while ($k < $total) {
            if (!$keep[$k]) {
                $k++;
                continue;
            }
            $hunkStart = $k;
            while ($k < $total && $keep[$k]) {
                $k++;
            }
            $hunkEnd = $k - 1;
            $oldStart = $ops[$hunkStart][2];
            $newStart = $ops[$hunkStart][3];
            $oldCount = 0;
            $newCount = 0;
            $body = [];
            for ($p = $hunkStart; $p <= $hunkEnd; $p++) {
                $type = $ops[$p][0];
                if ($type !== '+') {
                    $oldCount++;
                }
                if ($type !== '-') {
                    $newCount++;
                }
                $body[] = $type . $ops[$p][1];
            }
            $lines[] = sprintf('@@ -%d,%d +%d,%d @@', $oldStart, $oldCount, $newStart, $newCount);
            foreach ($body as $line) {
                $lines[] = $line;
            }
        }

        $truncated = count($lines) > self::MAX_DIFF_LINES;
        if ($truncated) {
            $lines = array_slice($lines, 0, self::MAX_DIFF_LINES);
            $lines[] = '... (diff truncated)';
        }

        return [
            'added_lines' => $added,
            'removed_lines' => $removed,
            'unified' => implode("\n", $lines),
            'truncated' => $truncated,
        ];
    }

    private static function prepareHtmlForMarkdown(string $html): string
    {
        // <ul class="tox-checklist"> 内的 li 注入勾选标记，便于 html-to-markdown 输出标准 GFM 清单
        $html = preg_replace_callback('/<ul\b[^>]*class="[^"]*\btox-checklist\b[^"]*"[^>]*>(.*?)<\/ul>/is', function (array $match): string {
            $inner = preg_replace_callback('/<li\b([^>]*)>(.*?)<\/li>/is', function (array $liMatch): string {
                $attrs = $liMatch[1];
                $body = $liMatch[2];
                $checked = (bool) preg_match('/tox-checklist--checked/i', $attrs);
                $marker = $checked ? 'DOOCHECKLISTDONE ' : 'DOOCHECKLISTTODO ';
                return '<li>' . $marker . $body . '</li>';
            }, $match[1]);
            return '<ul>' . ($inner ?? $match[1]) . '</ul>';
        }, $html) ?? $html;

        // <pre class="language-xxx"><code> → <pre><code class="language-xxx"> 供 html-to-markdown 识别语言
        $html = preg_replace(
            '/<pre\b[^>]*class="[^"]*\b(language-[a-z0-9_+-]+)\b[^"]*"[^>]*>\s*<code\b[^>]*>/i',
            '<pre><code class="$1">',
            $html
        ) ?? $html;

        return $html;
    }
}
