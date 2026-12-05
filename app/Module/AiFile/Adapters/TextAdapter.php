<?php

namespace App\Module\AiFile\Adapters;

use App\Models\File;
use App\Module\AiFile\AiFileException;
use App\Module\AiFile\DocumentConverter;

/**
 * 代码与纯文本适配器（type = code | txt）
 */
class TextAdapter implements FileAdapterInterface
{
    public const MAX_CONTENT_BYTES = 2 * 1024 * 1024; // 2MB
    private const DEFAULT_READ_LINES = 300;
    private const MAX_READ_CHARS = 50000;
    private const MAX_OPS = 30;
    private const MAX_SYMBOLS = 100;

    public function capabilities(File $file, int $permission): array
    {
        if ($file->size > self::MAX_CONTENT_BYTES) {
            return [];
        }
        return $permission >= 1
            ? ['read', 'patch', 'write', 'rollback']
            : ['read'];
    }

    public function outline(File $file, string $rawContent, array $options = []): array
    {
        $lines = DocumentConverter::splitLines($rawContent);
        $symbols = [];
        foreach ($lines as $idx => $line) {
            if (count($symbols) >= self::MAX_SYMBOLS) {
                break;
            }
            if (preg_match('/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:public\s+|protected\s+|private\s+|static\s+|abstract\s+|final\s+)*(class|interface|trait|enum|function|def|func|struct|type)\s+([A-Za-z_][A-Za-z0-9_]*)/', $line, $m)) {
                $symbols[] = [
                    'kind' => $m[1],
                    'name' => $m[2],
                    'line' => $idx + 1,
                ];
            }
        }

        return [
            'format' => $file->type === 'code' ? 'code' : 'text',
            'language' => strtolower((string) $file->ext) ?: 'plaintext',
            'total_lines' => count($lines),
            'total_chars' => mb_strlen($rawContent),
            'symbols' => $symbols,
        ];
    }

    public function read(File $file, string $rawContent, array $options = []): array
    {
        if (strlen($rawContent) > self::MAX_CONTENT_BYTES) {
            throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, '文件超过 2MB，不支持在线读取');
        }

        $warnings = [];
        if (isset($options['offset']) || isset($options['limit'])) {
            $offset = max(0, intval($options['offset'] ?? 0));
            $limit = max(1, min(self::MAX_READ_CHARS, intval($options['limit'] ?? self::MAX_READ_CHARS)));
            $totalChars = mb_strlen($rawContent);
            $slice = $offset >= $totalChars ? '' : mb_substr($rawContent, $offset, $limit);
            return [
                'view' => 'raw',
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

        $lines = DocumentConverter::splitLines($rawContent);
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
                $warnings[] = '单次读取内容超过 50000 字符上限，已截断；请缩小 start_line/end_line 范围。';
            }
            $actualEnd = $endLine;
        }

        return [
            'view' => 'raw',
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

        $current = str_replace(["\r\n", "\r"], "\n", $rawContent);
        foreach ($operations as $idx => $op) {
            $type = strtolower(trim((string) ($op['op'] ?? '')));
            switch ($type) {
                case 'replace':
                    $old = str_replace(["\r\n", "\r"], "\n", (string) ($op['old_text'] ?? ''));
                    $new = str_replace(["\r\n", "\r"], "\n", (string) ($op['new_text'] ?? ''));
                    if ($old === '') {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 replace 操作缺少 old_text");
                    }
                    $count = substr_count($current, $old);
                    if ($count === 0) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条 replace 未匹配到目标文本", ['op_index' => $idx, 'match_count' => 0]);
                    }
                    if ($count > 1) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条 replace 命中了 {$count} 处，请增加上下文以唯一定位", ['op_index' => $idx, 'match_count' => $count]);
                    }
                    $pos = (int) strpos($current, $old);
                    $current = substr($current, 0, $pos) . $new . substr($current, $pos + strlen($old));
                    break;

                case 'replace_lines':
                    $lines = DocumentConverter::splitLines($current);
                    $total = count($lines);
                    $start = intval($op['start_line'] ?? 0);
                    $end = intval($op['end_line'] ?? 0);
                    if ($start < 1 || $end < $start || $end > max(1, $total)) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 replace_lines 行号范围无效（{$start}..{$end}，总行数 {$total}）");
                    }
                    $newText = (string) ($op['new_text'] ?? '');
                    $replacement = $newText === '' ? [] : DocumentConverter::splitLines($newText);
                    if ($total === 0) {
                        $current = implode("\n", $replacement);
                    } else {
                        array_splice($lines, $start - 1, $end - $start + 1, $replacement);
                        $current = implode("\n", $lines);
                    }
                    break;

                case 'append':
                    $content = (string) ($op['content'] ?? '');
                    if ($content !== '') {
                        $current = $current === '' ? $content : rtrim($current, "\n") . "\n" . $content;
                    }
                    break;

                default:
                    throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条操作不支持 op={$type}");
            }
        }

        if (strlen($current) > self::MAX_CONTENT_BYTES) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '写入内容超过 2MB 大小限制');
        }

        return [
            'raw_content' => $current,
            'plain_text' => '',
            'applied_ops' => count($operations),
            'diff' => DocumentConverter::unifiedDiff($rawContent, $current),
            'warnings' => [],
        ];
    }

    public function write(File $file, string $rawContent, string $inputFormat, string $newContent): array
    {
        $format = strtolower(trim($inputFormat));
        if (!in_array($format, ['raw', 'text', 'code', 'markdown'], true)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "代码/文本文件不支持 {$inputFormat} 格式写入");
        }
        if (strlen($newContent) > self::MAX_CONTENT_BYTES) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '写入内容超过 2MB 大小限制');
        }
        return [
            'raw_content' => $newContent,
            'plain_text' => '',
            'diff' => DocumentConverter::unifiedDiff($rawContent, $newContent),
            'warnings' => [],
        ];
    }
}
