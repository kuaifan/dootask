<?php

namespace App\Module\AiFile\Adapters;

use App\Models\File;
use App\Models\WebSocket;
use App\Module\AiFile\AiFileException;
use App\Module\AiFile\DocumentConverter;
use App\Module\Apps;
use Carbon\Carbon;
use Firebase\JWT\JWT;
use GuzzleHttp\Client;
use PhpOffice\PhpPresentation\IOFactory as PresentationIOFactory;
use PhpOffice\PhpPresentation\PhpPresentation;
use PhpOffice\PhpPresentation\Shape\RichText;
use PhpOffice\PhpPresentation\Shape\Table as PptTable;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\IOFactory as SpreadsheetIOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpWord\Element\AbstractContainer;
use PhpOffice\PhpWord\Element\ListItem;
use PhpOffice\PhpWord\Element\ListItemRun;
use PhpOffice\PhpWord\Element\Table as WordTable;
use PhpOffice\PhpWord\Element\Text;
use PhpOffice\PhpWord\Element\TextRun;
use PhpOffice\PhpWord\Element\Title;
use PhpOffice\PhpWord\IOFactory as WordIOFactory;
use PhpOffice\PhpWord\PhpWord;

/**
 * Office 二进制文档适配器（word=.docx / excel=.xlsx / ppt=.pptx）
 * - 结构化读：Excel 按 Sheet/区域/公式读；Word 含标题与表格读；PPT 按页读
 * - 结构化写：Excel 原地单元格/追加行/建表/新建；Word/PPT 支持 Markdown/JSON 新建与追加
 * - OnlyOffice 在线互斥：双层检查（WebSocket 在线房间 + OnlyOffice Command Service info）
 */
class OfficeAdapter
{
    private const MAX_OFFICE_BYTES = 20 * 1024 * 1024; // 20MB
    private const MAX_READ_ROWS = 100;
    private const MAX_READ_COLS = 30;
    private const MAX_OPS = 50;

    /**
     * @return string[]
     */
    public function capabilities(File $file, int $permission): array
    {
        if (intval($file->size) > self::MAX_OFFICE_BYTES) {
            return [];
        }
        if ($permission < 1) {
            return ['read'];
        }
        return match ($file->type) {
            'excel', 'word', 'ppt' => ['read', 'patch', 'write', 'rollback'],
            default => ['read'],
        };
    }

    /**
     * 检测当前 Office 文件是否有活跃在线编辑者（防覆盖 OnlyOffice 内存协同会话）
     *
     * @return int[]|string[]
     */
    public function activeEditors(File $file): array
    {
        $wsUsers = WebSocket::wherePath("/single/file/{$file->id}")
            ->pluck('userid')
            ->map(fn ($id) => intval($id))
            ->filter(fn (int $id) => $id > 0)
            ->unique()
            ->values()
            ->all();

        if (!empty($wsUsers)) {
            return $wsUsers;
        }

        // 第二层：若安装且非单元测试环境，短超时探查 OnlyOffice CommandService info
        if (!app()->environment('testing') && Apps::isInstalled('office')) {
            return $this->queryOnlyOfficeActiveUsers($file);
        }

        return [];
    }

    /**
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public function outline(File $file, string $diskPath, array $options = []): array
    {
        $this->assertFileReadable($diskPath);
        $activeEditors = $this->activeEditors($file);

        $detail = match ($file->type) {
            'excel' => $this->excelOutline($diskPath),
            'word' => $this->wordOutline($diskPath),
            'ppt' => $this->pptOutline($diskPath),
            default => throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, "不支持的 Office 类型：{$file->type}"),
        };

        return array_merge($detail, [
            'office_active_editors' => count($activeEditors),
            'office_active_editor_ids' => $activeEditors,
        ]);
    }

    /**
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public function read(File $file, string $diskPath, array $options = []): array
    {
        $this->assertFileReadable($diskPath);

        return match ($file->type) {
            'excel' => $this->excelRead($diskPath, $options),
            'word' => $this->wordRead($diskPath, $options),
            'ppt' => $this->pptRead($diskPath, $options),
            default => throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, "不支持的 Office 类型：{$file->type}"),
        };
    }

    /**
     * 局部结构化修改（Excel 单元格/行/表，Word/PPT OOXML 无损局部替换），返回新二进制临时文件路径
     *
     * @param array<int, array<string, mixed>> $operations
     * @return array{temp_path: string, plain_text: string, applied_ops: int, diff: array<string, mixed>, warnings: string[]}
     */
    public function patchToTempFile(File $file, string $diskPath, array $operations): array
    {
        if (!in_array($file->type, ['excel', 'word', 'ppt'], true)) {
            throw new AiFileException(
                AiFileException::UNSUPPORTED_TYPE,
                "Office {$file->type} 文件暂不支持局部 patch"
            );
        }
        if (empty($operations)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'operations 不能为空');
        }
        if (count($operations) > self::MAX_OPS) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '单次最多支持 ' . self::MAX_OPS . ' 条操作');
        }

        $this->assertFileReadable($diskPath);

        if ($file->type === 'word') {
            $beforeSummary = $this->wordToMarkdown($diskPath)['markdown'];
            $tempPath = $this->createTempPath('docx');
            $res = (new OoxmlPatcher())->patchWord($diskPath, $tempPath, $operations);
            $afterSummary = $this->wordToMarkdown($tempPath)['markdown'];
            return [
                'temp_path' => $tempPath,
                'plain_text' => $afterSummary,
                'applied_ops' => $res['applied_ops'],
                'diff' => DocumentConverter::unifiedDiff($beforeSummary, $afterSummary),
                'warnings' => $res['warnings'],
            ];
        }

        if ($file->type === 'ppt') {
            $beforeSummary = $this->pptToSummary($diskPath);
            $tempPath = $this->createTempPath('pptx');
            $res = (new OoxmlPatcher())->patchPpt($diskPath, $tempPath, $operations);
            $afterSummary = $this->pptToSummary($tempPath);
            return [
                'temp_path' => $tempPath,
                'plain_text' => $afterSummary,
                'applied_ops' => $res['applied_ops'],
                'diff' => DocumentConverter::unifiedDiff($beforeSummary, $afterSummary),
                'warnings' => $res['warnings'],
            ];
        }

        $spreadsheet = SpreadsheetIOFactory::load($diskPath);
        $beforeSummary = $this->spreadsheetToSummary($spreadsheet);

        foreach ($operations as $idx => $op) {
            $type = strtolower(trim((string) ($op['op'] ?? '')));
            switch ($type) {
                case 'excel_add_sheet':
                    $name = trim((string) ($op['name'] ?? ''));
                    if ($name === '' || mb_strlen($name) > 31) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 excel_add_sheet 工作表名称无效（1-31字）");
                    }
                    if ($spreadsheet->sheetNameExists($name)) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "工作表「{$name}」已存在");
                    }
                    $newSheet = $spreadsheet->createSheet();
                    $newSheet->setTitle($name);
                    break;

                case 'excel_set_cells':
                    $sheet = $this->resolveSheet($spreadsheet, $op['sheet'] ?? 0, $idx);
                    $cells = $op['cells'] ?? null;
                    if (!is_array($cells) || empty($cells)) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 excel_set_cells 缺少 cells 对象");
                    }
                    foreach ($cells as $coord => $val) {
                        $coordStr = strtoupper(trim((string) $coord));
                        if (!preg_match('/^[A-Z]{1,3}[1-9][0-9]*$/', $coordStr)) {
                            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条单元格坐标无效：{$coordStr}");
                        }
                        $sheet->setCellValue($coordStr, $val);
                    }
                    break;

                case 'excel_append_rows':
                    $sheet = $this->resolveSheet($spreadsheet, $op['sheet'] ?? 0, $idx);
                    $rows = $op['rows'] ?? null;
                    if (!is_array($rows) || empty($rows)) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 excel_append_rows 缺少 rows 数组");
                    }
                    $highestRow = $sheet->getHighestDataRow();
                    // 空白表（A1 为空且 highestRow=1）从第 1 行写起
                    $startRow = ($highestRow === 1 && $sheet->getCell('A1')->getValue() === null) ? 1 : ($highestRow + 1);
                    foreach ($rows as $rowValues) {
                        if (!is_array($rowValues)) {
                            continue;
                        }
                        foreach (array_values($rowValues) as $colOffset => $cellVal) {
                            $colLetter = Coordinate::stringFromColumnIndex($colOffset + 1);
                            $sheet->setCellValue("{$colLetter}{$startRow}", $cellVal);
                        }
                        $startRow++;
                    }
                    break;

                case 'excel_clear_range':
                    $sheet = $this->resolveSheet($spreadsheet, $op['sheet'] ?? 0, $idx);
                    $range = strtoupper(trim((string) ($op['range'] ?? '')));
                    if (!preg_match('/^([A-Z]{1,3})([1-9][0-9]*)(?::([A-Z]{1,3})([1-9][0-9]*))?$/', $range, $m)) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 excel_clear_range 区域无效：{$range}");
                    }
                    $c1 = Coordinate::columnIndexFromString($m[1]);
                    $r1 = intval($m[2]);
                    $c2 = isset($m[3]) && $m[3] !== '' ? Coordinate::columnIndexFromString($m[3]) : $c1;
                    $r2 = isset($m[4]) && $m[4] !== '' ? intval($m[4]) : $r1;
                    for ($r = min($r1, $r2); $r <= max($r1, $r2); $r++) {
                        for ($c = min($c1, $c2); $c <= max($c1, $c2); $c++) {
                            $colLetter = Coordinate::stringFromColumnIndex($c);
                            $sheet->setCellValue("{$colLetter}{$r}", null);
                        }
                    }
                    break;

                default:
                    throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 Excel 操作不支持 op={$type}");
            }
        }

        $afterSummary = $this->spreadsheetToSummary($spreadsheet);
        $tempPath = $this->createTempPath('xlsx');
        $writer = SpreadsheetIOFactory::createWriter($spreadsheet, 'Xlsx');
        $writer->save($tempPath);

        return [
            'temp_path' => $tempPath,
            'plain_text' => $afterSummary,
            'applied_ops' => count($operations),
            'diff' => DocumentConverter::unifiedDiff($beforeSummary, $afterSummary),
            'warnings' => [],
        ];
    }

    /**
     * 整篇生成新的 Office 二进制文件（支持 Excel / Word / PPT），返回临时文件路径
     *
     * @return array{temp_path: string, plain_text: string, diff: array<string, mixed>, warnings: string[]}
     */
    public function writeToTempFile(File $file, ?string $existingDiskPath, string $inputFormat, string $newContent): array
    {
        $format = strtolower(trim($inputFormat));
        $beforeSummary = '';
        if ($existingDiskPath && is_file($existingDiskPath)) {
            try {
                $beforeSummary = match ($file->type) {
                    'excel' => $this->spreadsheetToSummary(SpreadsheetIOFactory::load($existingDiskPath)),
                    'word' => $this->wordToMarkdown($existingDiskPath)['markdown'],
                    'ppt' => $this->pptToSummary($existingDiskPath),
                    default => '',
                };
            } catch (\Throwable) {
                $beforeSummary = '';
            }
        }

        $warnings = [];
        switch ($file->type) {
            case 'excel':
                [$tempPath, $afterSummary] = $this->buildExcelFromInput($format, $newContent);
                break;

            case 'word':
                if ($existingDiskPath && is_file($existingDiskPath)) {
                    $warnings[] = '整篇覆盖写入 Word 会以干净排版重新生成文档，原文档的页眉页脚与批注不会保留。';
                }
                [$tempPath, $afterSummary] = $this->buildWordFromInput($format, $newContent);
                break;

            case 'ppt':
                [$tempPath, $afterSummary] = $this->buildPptFromInput($format, $newContent);
                break;

            default:
                throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, "不支持生成 Office 类型：{$file->type}");
        }

        return [
            'temp_path' => $tempPath,
            'plain_text' => $afterSummary,
            'diff' => DocumentConverter::unifiedDiff($beforeSummary, $afterSummary),
            'warnings' => $warnings,
        ];
    }

    /**
     * 解析空文件时回退到系统预置空白模板路径
     */
    public static function resolveDiskPath(File $file, ?string $storedRelPath): string
    {
        if ($storedRelPath && is_file(public_path($storedRelPath))) {
            return public_path($storedRelPath);
        }
        $ext = match ($file->type) {
            'word' => 'docx',
            'excel' => 'xlsx',
            'ppt' => 'pptx',
            default => strtolower((string) $file->ext),
        };
        return public_path("assets/office/empty.{$ext}");
    }

    /* ==================== Excel 实现 ==================== */

    /**
     * @return array<string, mixed>
     */
    private function excelOutline(string $diskPath): array
    {
        $spreadsheet = SpreadsheetIOFactory::load($diskPath);
        $sheets = [];
        foreach ($spreadsheet->getAllSheets() as $idx => $sheet) {
            $rows = $sheet->getHighestDataRow();
            $highestCol = $sheet->getHighestDataColumn();
            $cols = Coordinate::columnIndexFromString($highestCol);
            $headerPreview = [];
            $previewCols = min($cols, 12);
            for ($c = 1; $c <= $previewCols; $c++) {
                $colLetter = Coordinate::stringFromColumnIndex($c);
                $val = $sheet->getCell("{$colLetter}1")->getFormattedValue();
                if ($val !== null && trim((string) $val) !== '') {
                    $headerPreview[] = trim((string) $val);
                }
            }
            $sheets[] = [
                'index' => $idx,
                'name' => $sheet->getTitle(),
                'rows' => $rows,
                'cols' => $cols,
                'header_preview' => $headerPreview,
            ];
        }

        return [
            'format' => 'excel',
            'sheets' => $sheets,
        ];
    }

    /**
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    private function excelRead(string $diskPath, array $options): array
    {
        $spreadsheet = SpreadsheetIOFactory::load($diskPath);
        $sheet = $this->resolveSheet($spreadsheet, $options['sheet'] ?? 0, 0);
        $view = strtolower(trim((string) ($options['view'] ?? 'default')));
        $includeFormulas = filter_var($options['include_formulas'] ?? false, FILTER_VALIDATE_BOOLEAN);

        $totalRows = $sheet->getHighestDataRow();
        $totalCols = Coordinate::columnIndexFromString($sheet->getHighestDataColumn());

        $r1 = 1;
        $r2 = min($totalRows, self::MAX_READ_ROWS);
        $c1 = 1;
        $c2 = min($totalCols, self::MAX_READ_COLS);

        $rangeOpt = strtoupper(trim((string) ($options['range'] ?? '')));
        if ($rangeOpt !== '') {
            if (!preg_match('/^([A-Z]{1,3})([1-9][0-9]*):([A-Z]{1,3})([1-9][0-9]*)$/', $rangeOpt, $m)) {
                throw new AiFileException(AiFileException::FORMAT_INVALID, "Excel range 格式无效（示例 A1:H50）：{$rangeOpt}");
            }
            $c1 = Coordinate::columnIndexFromString($m[1]);
            $r1 = intval($m[2]);
            $c2 = min(Coordinate::columnIndexFromString($m[3]), $c1 + self::MAX_READ_COLS - 1);
            $r2 = min(intval($m[4]), $r1 + self::MAX_READ_ROWS - 1);
        }

        $matrix = [];
        for ($r = $r1; $r <= $r2; $r++) {
            $row = [];
            for ($c = $c1; $c <= $c2; $c++) {
                $colLetter = Coordinate::stringFromColumnIndex($c);
                $cell = $sheet->getCell("{$colLetter}{$r}");
                $rawVal = $cell->getValue();
                if ($includeFormulas && is_string($rawVal) && str_starts_with($rawVal, '=')) {
                    $calc = $cell->getCalculatedValue();
                    $row[] = "{$calc} ({$rawVal})";
                } else {
                    $row[] = trim((string) ($cell->getFormattedValue() ?? ''));
                }
            }
            $matrix[] = $row;
        }

        $rangeLabel = Coordinate::stringFromColumnIndex($c1) . $r1 . ':' . Coordinate::stringFromColumnIndex($c2) . $r2;
        if ($view === 'json') {
            $content = json_encode(['sheet' => $sheet->getTitle(), 'range' => $rangeLabel, 'rows' => $matrix], JSON_UNESCAPED_UNICODE) ?: '{}';
        } else {
            $content = $this->matrixToMarkdownTable($matrix, $c1, $r1);
            $view = 'table';
        }

        return [
            'view' => $view,
            'range' => [
                'sheet' => $sheet->getTitle(),
                'range' => $rangeLabel,
                'total_rows' => $totalRows,
                'total_cols' => $totalCols,
                'has_more' => $r2 < $totalRows || $c2 < $totalCols,
            ],
            'content' => $content,
            'warnings' => [],
        ];
    }

    /**
     * @return array{0: string, 1: string}
     */
    private function buildExcelFromInput(string $format, string $newContent): array
    {
        $spreadsheet = new Spreadsheet();
        if ($format === 'json') {
            $decoded = json_decode($newContent, true);
            if (!is_array($decoded) || empty($decoded['sheets']) || !is_array($decoded['sheets'])) {
                throw new AiFileException(AiFileException::FORMAT_INVALID, 'Excel JSON 写入必须包含 sheets 数组');
            }
            foreach ($decoded['sheets'] as $idx => $sheetSpec) {
                $sheet = $idx === 0 ? $spreadsheet->getActiveSheet() : $spreadsheet->createSheet();
                $title = trim((string) ($sheetSpec['name'] ?? ('Sheet' . ($idx + 1))));
                $sheet->setTitle(mb_substr($title, 0, 31));
                $rows = is_array($sheetSpec['rows'] ?? null) ? $sheetSpec['rows'] : [];
                foreach ($rows as $rIdx => $rowValues) {
                    if (!is_array($rowValues)) {
                        continue;
                    }
                    foreach (array_values($rowValues) as $cIdx => $val) {
                        $colLetter = Coordinate::stringFromColumnIndex($cIdx + 1);
                        $sheet->setCellValue($colLetter . ($rIdx + 1), $val);
                    }
                }
            }
        } elseif (in_array($format, ['markdown', 'md', 'csv', 'raw'], true)) {
            $sheet = $spreadsheet->getActiveSheet();
            $sheet->setTitle('Sheet1');
            $rows = $this->parseTableRows($newContent);
            foreach ($rows as $rIdx => $rowValues) {
                foreach (array_values($rowValues) as $cIdx => $val) {
                    $colLetter = Coordinate::stringFromColumnIndex($cIdx + 1);
                    $sheet->setCellValue($colLetter . ($rIdx + 1), $val);
                }
            }
        } else {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "Excel 写入仅支持 json/markdown/csv 格式，收到 {$format}");
        }

        $tempPath = $this->createTempPath('xlsx');
        $writer = SpreadsheetIOFactory::createWriter($spreadsheet, 'Xlsx');
        $writer->save($tempPath);

        return [$tempPath, $this->spreadsheetToSummary($spreadsheet)];
    }

    /* ==================== Word 实现 ==================== */

    /**
     * @return array<string, mixed>
     */
    private function wordOutline(string $diskPath): array
    {
        $parsed = $this->wordToMarkdown($diskPath);
        $outline = DocumentConverter::extractMarkdownOutline($parsed['markdown'], 6);
        return [
            'format' => 'word',
            'headings' => $outline['headings'],
            'stats' => array_merge($outline['stats'], ['tables' => $parsed['table_count']]),
        ];
    }

    /**
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    private function wordRead(string $diskPath, array $options): array
    {
        $parsed = $this->wordToMarkdown($diskPath);
        $lines = DocumentConverter::splitLines($parsed['markdown']);
        $totalLines = count($lines);
        $startLine = max(1, intval($options['start_line'] ?? 1));
        $endLine = max($startLine, min($totalLines, intval($options['end_line'] ?? ($startLine + 299))));
        $slice = ($totalLines === 0 || $startLine > $totalLines)
            ? ''
            : implode("\n", array_slice($lines, $startLine - 1, $endLine - $startLine + 1));

        return [
            'view' => 'markdown',
            'range' => [
                'start_line' => $totalLines === 0 ? 0 : $startLine,
                'end_line' => min($totalLines, $endLine),
                'total_lines' => $totalLines,
                'has_more' => $endLine < $totalLines,
            ],
            'content' => $slice,
            'warnings' => [],
        ];
    }

    /**
     * @return array{markdown: string, table_count: int}
     */
    private function wordToMarkdown(string $diskPath): array
    {
        $phpWord = WordIOFactory::load($diskPath);
        $blocks = [];
        $tableCount = 0;

        foreach ($phpWord->getSections() as $section) {
            foreach ($section->getElements() as $element) {
                if ($element instanceof Title) {
                    $depth = max(1, min(6, intval($element->getDepth()) ?: 1));
                    $titleText = trim($this->extractWordElementText($element->getText()));
                    if ($titleText !== '') {
                        $blocks[] = str_repeat('#', $depth) . ' ' . $titleText;
                    }
                } elseif ($element instanceof WordTable) {
                    $tableCount++;
                    $tableRows = [];
                    foreach ($element->getRows() as $row) {
                        $cells = [];
                        foreach ($row->getCells() as $cell) {
                            $cellTexts = [];
                            foreach ($cell->getElements() as $cellEl) {
                                $t = trim($this->extractWordElementText($cellEl));
                                if ($t !== '') {
                                    $cellTexts[] = $t;
                                }
                            }
                            $cells[] = str_replace('|', '\\|', implode(' ', $cellTexts));
                        }
                        if (!empty($cells)) {
                            $tableRows[] = $cells;
                        }
                    }
                    if (!empty($tableRows)) {
                        $blocks[] = $this->simpleRowsToMarkdownTable($tableRows);
                    }
                } elseif ($element instanceof ListItem || $element instanceof ListItemRun) {
                    $t = trim($this->extractWordElementText($element));
                    if ($t !== '') {
                        $blocks[] = '- ' . $t;
                    }
                } else {
                    $t = trim($this->extractWordElementText($element));
                    if ($t !== '') {
                        $blocks[] = $t;
                    }
                }
            }
        }

        return [
            'markdown' => implode("\n\n", $blocks),
            'table_count' => $tableCount,
        ];
    }

    private function extractWordElementText(mixed $element): string
    {
        if (is_string($element)) {
            return $element;
        }
        if ($element instanceof Text) {
            return (string) $element->getText();
        }
        if ($element instanceof TextRun || $element instanceof ListItemRun || $element instanceof AbstractContainer) {
            $out = '';
            foreach ($element->getElements() as $child) {
                $out .= $this->extractWordElementText($child);
            }
            return $out;
        }
        if ($element instanceof ListItem) {
            return $this->extractWordElementText($element->getTextObject());
        }
        if (is_object($element) && method_exists($element, 'getText')) {
            $text = $element->getText();
            return is_string($text) ? $text : $this->extractWordElementText($text);
        }
        return '';
    }

    /**
     * @return array{0: string, 1: string}
     */
    private function buildWordFromInput(string $format, string $newContent): array
    {
        if (!in_array($format, ['markdown', 'md', 'raw', 'text'], true)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "Word 写入仅支持 markdown/text 格式，收到 {$format}");
        }

        $phpWord = new PhpWord();
        $phpWord->addTitleStyle(1, ['size' => 18, 'bold' => true]);
        $phpWord->addTitleStyle(2, ['size' => 15, 'bold' => true]);
        $phpWord->addTitleStyle(3, ['size' => 13, 'bold' => true]);

        $section = $phpWord->addSection();
        $lines = DocumentConverter::splitLines($newContent);
        $i = 0;
        $total = count($lines);

        while ($i < $total) {
            $line = trim($lines[$i]);
            if ($line === '') {
                $i++;
                continue;
            }
            // Markdown 标题
            if (preg_match('/^(#{1,6})\s+(.+)$/', $line, $m)) {
                $level = min(3, strlen($m[1]));
                $section->addTitle(trim($m[2]), $level);
                $i++;
                continue;
            }
            // Markdown 表格块
            if (str_starts_with($line, '|') && str_ends_with($line, '|')) {
                $tableLines = [];
                while ($i < $total && str_starts_with(trim($lines[$i]), '|') && str_ends_with(trim($lines[$i]), '|')) {
                    $tableLines[] = trim($lines[$i]);
                    $i++;
                }
                $rows = $this->parseTableRows(implode("\n", $tableLines));
                if (!empty($rows)) {
                    $table = $section->addTable(['borderSize' => 6, 'borderColor' => 'CBD5E1', 'cellMargin' => 80]);
                    foreach ($rows as $rowValues) {
                        $table->addRow();
                        foreach ($rowValues as $cellVal) {
                            $table->addCell(2400)->addText((string) $cellVal);
                        }
                    }
                }
                continue;
            }
            // 无序列表项
            if (preg_match('/^[-*+]\s+(.+)$/', $line, $m)) {
                $section->addListItem(trim($m[1]));
                $i++;
                continue;
            }
            $section->addText($line);
            $i++;
        }

        $tempPath = $this->createTempPath('docx');
        $writer = WordIOFactory::createWriter($phpWord, 'Word2007');
        $writer->save($tempPath);

        return [$tempPath, $newContent];
    }

    /* ==================== PPT 实现 ==================== */

    /**
     * @return array<string, mixed>
     */
    private function pptOutline(string $diskPath): array
    {
        $presentation = PresentationIOFactory::load($diskPath);
        $slides = [];
        foreach ($presentation->getAllSlides() as $idx => $slide) {
            $texts = $this->extractSlideTexts($slide);
            $slides[] = [
                'index' => $idx + 1,
                'title' => $texts[0] ?? '',
                'text_blocks' => count($texts),
                'chars' => mb_strlen(implode("\n", $texts)),
            ];
        }
        return [
            'format' => 'ppt',
            'total_slides' => count($slides),
            'slides' => $slides,
        ];
    }

    /**
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    private function pptRead(string $diskPath, array $options): array
    {
        $presentation = PresentationIOFactory::load($diskPath);
        $all = $presentation->getAllSlides();
        $total = count($all);
        $from = max(1, intval($options['slide_from'] ?? 1));
        $to = max($from, min($total, intval($options['slide_to'] ?? min($total, $from + 19))));

        $blocks = [];
        for ($i = $from; $i <= $to; $i++) {
            $texts = $this->extractSlideTexts($all[$i - 1]);
            $blocks[] = "## Slide {$i}\n" . (empty($texts) ? '(空白页)' : implode("\n", $texts));
        }

        return [
            'view' => 'slides',
            'range' => [
                'slide_from' => $total === 0 ? 0 : $from,
                'slide_to' => min($total, $to),
                'total_slides' => $total,
                'has_more' => $to < $total,
            ],
            'content' => implode("\n\n", $blocks),
            'warnings' => [],
        ];
    }

    /**
     * @return array{0: string, 1: string}
     */
    private function buildPptFromInput(string $format, string $newContent): array
    {
        $slidesSpec = [];
        if ($format === 'json') {
            $decoded = json_decode($newContent, true);
            if (!is_array($decoded) || empty($decoded['slides']) || !is_array($decoded['slides'])) {
                throw new AiFileException(AiFileException::FORMAT_INVALID, 'PPT JSON 写入必须包含 slides 数组');
            }
            foreach ($decoded['slides'] as $slide) {
                if (!is_array($slide)) {
                    continue;
                }
                $slidesSpec[] = [
                    'title' => trim((string) ($slide['title'] ?? '')),
                    'bullets' => array_values(array_map('strval', is_array($slide['bullets'] ?? null) ? $slide['bullets'] : [])),
                ];
            }
        } elseif (in_array($format, ['markdown', 'md', 'raw', 'text'], true)) {
            $chunks = preg_split('/^\s*---\s*$/m', $newContent) ?: [$newContent];
            foreach ($chunks as $chunk) {
                $lines = array_values(array_filter(array_map('trim', DocumentConverter::splitLines($chunk)), fn (string $l) => $l !== ''));
                if (empty($lines)) {
                    continue;
                }
                $title = preg_replace('/^#{1,6}\s+/', '', array_shift($lines)) ?? '';
                $bullets = array_map(fn (string $l) => preg_replace('/^[-*+]\s+/', '', $l) ?? $l, $lines);
                $slidesSpec[] = ['title' => trim($title), 'bullets' => $bullets];
            }
        } else {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "PPT 写入仅支持 json/markdown 格式，收到 {$format}");
        }

        if (empty($slidesSpec)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'PPT 内容不能为空');
        }

        $presentation = new PhpPresentation();
        $summaryLines = [];
        foreach ($slidesSpec as $idx => $spec) {
            $slide = $idx === 0 ? $presentation->getActiveSlide() : $presentation->createSlide();
            $titleShape = $slide->createRichTextShape()->setHeight(80)->setWidth(840)->setOffsetX(60)->setOffsetY(40);
            $titleRun = $titleShape->createTextRun($spec['title'] ?: ('Slide ' . ($idx + 1)));
            $titleRun->getFont()->setBold(true)->setSize(24);

            $summaryLines[] = '## Slide ' . ($idx + 1) . ': ' . $spec['title'];

            if (!empty($spec['bullets'])) {
                $bodyShape = $slide->createRichTextShape()->setHeight(380)->setWidth(840)->setOffsetX(60)->setOffsetY(140);
                foreach ($spec['bullets'] as $bIdx => $bullet) {
                    $para = $bIdx === 0 ? $bodyShape->getActiveParagraph() : $bodyShape->createParagraph();
                    $run = $para->createTextRun('• ' . $bullet);
                    $run->getFont()->setSize(16);
                    $summaryLines[] = '- ' . $bullet;
                }
            }
        }

        $tempPath = $this->createTempPath('pptx');
        $writer = PresentationIOFactory::createWriter($presentation, 'PowerPoint2007');
        $writer->save($tempPath);

        return [$tempPath, implode("\n", $summaryLines)];
    }

    /**
     * @param \PhpOffice\PhpPresentation\Slide $slide
     * @return string[]
     */
    private function extractSlideTexts($slide): array
    {
        $texts = [];
        foreach ($slide->getShapeCollection() as $shape) {
            if ($shape instanceof RichText) {
                $paraTexts = [];
                foreach ($shape->getParagraphs() as $paragraph) {
                    $line = '';
                    foreach ($paragraph->getRichTextElements() as $el) {
                        $line .= $el->getText();
                    }
                    if (trim($line) !== '') {
                        $paraTexts[] = trim($line);
                    }
                }
                if (!empty($paraTexts)) {
                    $texts[] = implode("\n", $paraTexts);
                }
            } elseif ($shape instanceof PptTable) {
                foreach ($shape->getRows() as $row) {
                    $cells = [];
                    foreach ($row->getCells() as $cell) {
                        $cells[] = trim($cell->getPlainText());
                    }
                    if (!empty(array_filter($cells))) {
                        $texts[] = '| ' . implode(' | ', $cells) . ' |';
                    }
                }
            }
        }
        return $texts;
    }

    private function pptToSummary(string $diskPath): string
    {
        $res = $this->pptRead($diskPath, ['slide_from' => 1, 'slide_to' => 50]);
        return (string) ($res['content'] ?? '');
    }

    /* ==================== 通用辅助 ==================== */

    private function resolveSheet(Spreadsheet $spreadsheet, mixed $selector, int $opIndex): \PhpOffice\PhpSpreadsheet\Worksheet\Worksheet
    {
        if (is_int($selector) || (is_string($selector) && ctype_digit($selector))) {
            $idx = intval($selector);
            if ($idx >= 0 && $idx < $spreadsheet->getSheetCount()) {
                return $spreadsheet->getSheet($idx);
            }
            throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$opIndex} 条操作未找到索引为 {$idx} 的工作表");
        }
        $name = trim((string) $selector);
        if ($name === '') {
            return $spreadsheet->getSheet(0);
        }
        $sheet = $spreadsheet->getSheetByName($name);
        if (!$sheet) {
            throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$opIndex} 条操作未找到工作表「{$name}」");
        }
        return $sheet;
    }

    private function spreadsheetToSummary(Spreadsheet $spreadsheet): string
    {
        $parts = [];
        foreach ($spreadsheet->getAllSheets() as $sheet) {
            $parts[] = '### Sheet: ' . $sheet->getTitle();
            $maxR = min($sheet->getHighestDataRow(), self::MAX_READ_ROWS);
            $maxC = min(Coordinate::columnIndexFromString($sheet->getHighestDataColumn()), self::MAX_READ_COLS);
            for ($r = 1; $r <= $maxR; $r++) {
                $vals = [];
                for ($c = 1; $c <= $maxC; $c++) {
                    $col = Coordinate::stringFromColumnIndex($c);
                    $vals[] = trim((string) ($sheet->getCell("{$col}{$r}")->getFormattedValue() ?? ''));
                }
                if (!empty(array_filter($vals, fn (string $v) => $v !== ''))) {
                    $parts[] = "R{$r}: " . implode("\t", $vals);
                }
            }
        }
        return implode("\n", $parts);
    }

    /**
     * @param array<int, string[]> $matrix
     */
    private function matrixToMarkdownTable(array $matrix, int $startCol, int $startRow): string
    {
        if (empty($matrix)) {
            return '(空白工作表)';
        }
        $colCount = count($matrix[0]);
        $headers = ['Row'];
        for ($i = 0; $i < $colCount; $i++) {
            $headers[] = Coordinate::stringFromColumnIndex($startCol + $i);
        }
        $lines = [
            '| ' . implode(' | ', $headers) . ' |',
            '| ' . implode(' | ', array_fill(0, count($headers), '---')) . ' |',
        ];
        foreach ($matrix as $offset => $row) {
            $escaped = array_map(fn (string $v) => str_replace(['|', "\r", "\n"], ['\\|', ' ', ' '], $v), $row);
            $lines[] = '| ' . ($startRow + $offset) . ' | ' . implode(' | ', $escaped) . ' |';
        }
        return implode("\n", $lines);
    }

    /**
     * @param array<int, string[]> $rows
     */
    private function simpleRowsToMarkdownTable(array $rows): string
    {
        $maxCols = max(array_map('count', $rows));
        $normalized = array_map(fn (array $r) => array_pad($r, $maxCols, ''), $rows);
        $lines = [
            '| ' . implode(' | ', $normalized[0]) . ' |',
            '| ' . implode(' | ', array_fill(0, $maxCols, '---')) . ' |',
        ];
        for ($i = 1; $i < count($normalized); $i++) {
            $lines[] = '| ' . implode(' | ', $normalized[$i]) . ' |';
        }
        return implode("\n", $lines);
    }

    /**
     * @return array<int, string[]>
     */
    private function parseTableRows(string $text): array
    {
        $rows = [];
        foreach (DocumentConverter::splitLines($text) as $rawLine) {
            $line = trim($rawLine);
            if ($line === '') {
                continue;
            }
            if (str_starts_with($line, '|') && str_ends_with($line, '|')) {
                // 跳过 Markdown 表头分隔行 | --- | --- |
                if (preg_match('/^\|[\s:\-|]+\|$/', $line)) {
                    continue;
                }
                $inner = trim($line, '|');
                $rows[] = array_map('trim', explode('|', $inner));
            } else {
                $rows[] = str_getcsv($line);
            }
        }
        return $rows;
    }

    /**
     * @return string[]
     */
    private function queryOnlyOfficeActiveUsers(File $file): array
    {
        try {
            $fileType = match ($file->type) {
                'word' => 'docx',
                'excel' => 'xlsx',
                'ppt' => 'pptx',
                default => strtolower((string) $file->ext),
            };
            $timestamp = $file->updated_at ? Carbon::parse($file->updated_at)->timestamp : 0;
            $key = "{$fileType}-{$file->id}-{$timestamp}";
            $payload = ['c' => 'info', 'key' => $key];
            $token = JWT::encode($payload, (string) config('app.key'), 'HS256');

            $client = new Client(['timeout' => 1.5, 'connect_timeout' => 1.0]);
            $resp = $client->post('http://nginx/office/coauthoring/CommandService.ashx', [
                'headers' => ['Authorization' => 'Bearer ' . $token],
                'json' => array_merge($payload, ['token' => $token]),
            ]);
            $body = json_decode((string) $resp->getBody(), true);
            if (is_array($body) && intval($body['error'] ?? -1) === 0 && !empty($body['users']) && is_array($body['users'])) {
                return array_values(array_map('strval', $body['users']));
            }
        } catch (\Throwable) {
            // OnlyOffice 探针不可达时降级，不阻塞流程
        }
        return [];
    }

    private function assertFileReadable(string $diskPath): void
    {
        if (!is_file($diskPath)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'Office 源文件不存在');
        }
        if ((filesize($diskPath) ?: 0) > self::MAX_OFFICE_BYTES) {
            throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, 'Office 文件超过 20MB，暂不支持在线结构化解析');
        }
    }

    private function createTempPath(string $ext): string
    {
        $dir = (function_exists('app') && app()->bound('path.storage'))
            ? storage_path('framework/cache/aifile')
            : (rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'dootask_aifile');
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        return $dir . DIRECTORY_SEPARATOR . uniqid('office_', true) . '.' . $ext;
    }
}
