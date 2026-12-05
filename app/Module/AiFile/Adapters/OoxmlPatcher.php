<?php

namespace App\Module\AiFile\Adapters;

use App\Module\AiFile\AiFileException;
use DOMDocument;
use DOMElement;
use DOMNode;
use DOMXPath;
use ZipArchive;

/**
 * Word(.docx) / PPT(.pptx) OOXML 原地无损局部修改器
 *
 * 直接操作 ZIP 包内 XML 文本节点（支持跨 <w:r>/<a:r> Run 拆分匹配），
 * 100% 保留原有排版、字体样式、颜色、表格合并、页眉页脚、母版与媒体资源。
 */
class OoxmlPatcher
{
    private const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    private const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
    private const NS_XML = 'http://www.w3.org/XML/1998/namespace';

    /**
     * 对 Word(.docx) 执行无损局部修改并输出到目标临时文件
     *
     * @param array<int, array<string, mixed>> $operations
     * @return array{applied_ops: int, warnings: string[]}
     */
    public function patchWord(string $sourcePath, string $destPath, array $operations): array
    {
        if (!copy($sourcePath, $destPath)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '无法复制 Word 文件用于局部修改');
        }

        $zip = new ZipArchive();
        if ($zip->open($destPath) !== true) {
            @unlink($destPath);
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'Word 文件不是有效的 .docx 压缩包');
        }

        try {
            $loadedDocs = [];
            $dirtyEntries = [];
            $warnings = [];

            foreach ($operations as $idx => $op) {
                $type = strtolower(trim((string) ($op['op'] ?? '')));
                switch ($type) {
                    case 'word_replace':
                        $oldText = (string) ($op['old_text'] ?? '');
                        if ($oldText === '') {
                            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 word_replace 缺少 old_text");
                        }
                        if (!array_key_exists('new_text', $op)) {
                            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 word_replace 缺少 new_text");
                        }
                        $newText = (string) $op['new_text'];
                        $replaceAll = filter_var($op['replace_all'] ?? false, FILTER_VALIDATE_BOOLEAN);
                        $occurrence = isset($op['occurrence']) ? intval($op['occurrence']) : 0;
                        $scope = strtolower(trim((string) ($op['scope'] ?? 'body')));
                        if (!in_array($scope, ['body', 'all'], true)) {
                            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 word_replace 的 scope 只能是 body 或 all");
                        }

                        $entries = $this->wordTargetEntries($zip, $scope);
                        $changed = $this->replaceAcrossEntries(
                            $zip,
                            $loadedDocs,
                            $entries,
                            self::NS_W,
                            'w',
                            'p',
                            't',
                            $oldText,
                            $newText,
                            $replaceAll,
                            $occurrence,
                            "第 {$idx} 条 word_replace"
                        );
                        foreach ($changed as $entry) {
                            $dirtyEntries[$entry] = true;
                        }
                        break;

                    case 'word_append_paragraph':
                        $text = (string) ($op['text'] ?? ($op['content'] ?? ''));
                        if ($text === '') {
                            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 word_append_paragraph 缺少 text");
                        }
                        $style = strtolower(trim((string) ($op['style'] ?? 'normal')));
                        $doc = $this->loadXmlEntry($zip, $loadedDocs, 'word/document.xml');
                        $this->appendWordParagraph($doc, $text, $style);
                        $dirtyEntries['word/document.xml'] = true;
                        break;

                    default:
                        throw new AiFileException(
                            AiFileException::FORMAT_INVALID,
                            "第 {$idx} 条 Word 操作不支持 op={$type}（支持：word_replace / word_append_paragraph）"
                        );
                }
            }

            foreach (array_keys($dirtyEntries) as $entry) {
                $xml = $loadedDocs[$entry]->saveXML();
                if ($xml === false) {
                    throw new AiFileException(AiFileException::FORMAT_INVALID, "序列化 {$entry} 失败");
                }
                $zip->addFromString($entry, $xml);
            }

            $zip->close();
            return [
                'applied_ops' => count($operations),
                'warnings' => $warnings,
            ];
        } catch (\Throwable $e) {
            $zip->close();
            @unlink($destPath);
            throw $e;
        }
    }

    /**
     * 对 PPT(.pptx) 执行无损局部修改并输出到目标临时文件
     *
     * @param array<int, array<string, mixed>> $operations
     * @return array{applied_ops: int, warnings: string[]}
     */
    public function patchPpt(string $sourcePath, string $destPath, array $operations): array
    {
        if (!copy($sourcePath, $destPath)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '无法复制 PPT 文件用于局部修改');
        }

        $zip = new ZipArchive();
        if ($zip->open($destPath) !== true) {
            @unlink($destPath);
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'PPT 文件不是有效的 .pptx 压缩包');
        }

        try {
            $loadedDocs = [];
            $dirtyEntries = [];
            $allSlides = $this->pptSlideEntries($zip);
            if (empty($allSlides)) {
                throw new AiFileException(AiFileException::FORMAT_INVALID, 'PPT 中未找到任何幻灯片 XML');
            }

            foreach ($operations as $idx => $op) {
                $type = strtolower(trim((string) ($op['op'] ?? '')));
                switch ($type) {
                    case 'ppt_replace':
                        $oldText = (string) ($op['old_text'] ?? '');
                        if ($oldText === '') {
                            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 ppt_replace 缺少 old_text");
                        }
                        if (!array_key_exists('new_text', $op)) {
                            throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 ppt_replace 缺少 new_text");
                        }
                        $newText = (string) $op['new_text'];
                        $replaceAll = filter_var($op['replace_all'] ?? false, FILTER_VALIDATE_BOOLEAN);
                        $occurrence = isset($op['occurrence']) ? intval($op['occurrence']) : 0;
                        $slideNum = isset($op['slide']) ? intval($op['slide']) : 0;

                        if ($slideNum > 0) {
                            $target = "ppt/slides/slide{$slideNum}.xml";
                            if (!in_array($target, $allSlides, true)) {
                                throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 ppt_replace 指定的第 {$slideNum} 页不存在");
                            }
                            $entries = [$target];
                        } else {
                            $entries = $allSlides;
                        }

                        $changed = $this->replaceAcrossEntries(
                            $zip,
                            $loadedDocs,
                            $entries,
                            self::NS_A,
                            'a',
                            'p',
                            't',
                            $oldText,
                            $newText,
                            $replaceAll,
                            $occurrence,
                            "第 {$idx} 条 ppt_replace"
                        );
                        foreach ($changed as $entry) {
                            $dirtyEntries[$entry] = true;
                        }
                        break;

                    default:
                        throw new AiFileException(
                            AiFileException::FORMAT_INVALID,
                            "第 {$idx} 条 PPT 操作不支持 op={$type}（支持：ppt_replace）"
                        );
                }
            }

            foreach (array_keys($dirtyEntries) as $entry) {
                $xml = $loadedDocs[$entry]->saveXML();
                if ($xml === false) {
                    throw new AiFileException(AiFileException::FORMAT_INVALID, "序列化 {$entry} 失败");
                }
                $zip->addFromString($entry, $xml);
            }

            $zip->close();
            return [
                'applied_ops' => count($operations),
                'warnings' => [],
            ];
        } catch (\Throwable $e) {
            $zip->close();
            @unlink($destPath);
            throw $e;
        }
    }

    /**
     * @return string[]
     */
    private function wordTargetEntries(ZipArchive $zip, string $scope): array
    {
        $entries = [];
        if ($zip->locateName('word/document.xml') !== false) {
            $entries[] = 'word/document.xml';
        }
        if ($scope === 'all') {
            $headers = [];
            $footers = [];
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = $zip->getNameIndex($i);
                if (!is_string($name)) {
                    continue;
                }
                if (preg_match('#^word/header\d*\.xml$#', $name)) {
                    $headers[] = $name;
                } elseif (preg_match('#^word/footer\d*\.xml$#', $name)) {
                    $footers[] = $name;
                }
            }
            natsort($headers);
            natsort($footers);
            $entries = array_merge($entries, array_values($headers), array_values($footers));
        }
        if (empty($entries)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'Word 文件缺少 word/document.xml');
        }
        return $entries;
    }

    /**
     * @return string[]
     */
    private function pptSlideEntries(ZipArchive $zip): array
    {
        $slides = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = $zip->getNameIndex($i);
            if (is_string($name) && preg_match('#^ppt/slides/slide(\d+)\.xml$#', $name, $m)) {
                $slides[intval($m[1])] = $name;
            }
        }
        ksort($slides);
        return array_values($slides);
    }

    /**
     * @param array<string, DOMDocument> $loadedDocs
     */
    private function loadXmlEntry(ZipArchive $zip, array &$loadedDocs, string $entry): DOMDocument
    {
        if (isset($loadedDocs[$entry])) {
            return $loadedDocs[$entry];
        }
        $raw = $zip->getFromName($entry);
        if (!is_string($raw) || $raw === '') {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "读取 {$entry} 失败");
        }
        $doc = new DOMDocument('1.0', 'UTF-8');
        $doc->preserveWhiteSpace = true;
        $doc->formatOutput = false;
        $prev = libxml_use_internal_errors(true);
        $ok = $doc->loadXML($raw, LIBXML_NONET | LIBXML_COMPACT);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);
        if (!$ok) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "解析 {$entry} XML 失败");
        }
        $loadedDocs[$entry] = $doc;
        return $doc;
    }

    /**
     * 跨 XML 条目执行段落级跨 Run 精确替换
     *
     * @param array<string, DOMDocument> $loadedDocs
     * @param string[] $entries
     * @return string[] 实际发生改动的 XML 条目名
     */
    private function replaceAcrossEntries(
        ZipArchive $zip,
        array &$loadedDocs,
        array $entries,
        string $ns,
        string $prefix,
        string $paraTag,
        string $textTag,
        string $oldText,
        string $newText,
        bool $replaceAll,
        int $occurrence,
        string $opLabel
    ): array {
        $oldLen = mb_strlen($oldText, 'UTF-8');
        /** @var array<int, array{entry: string, para: DOMElement, runs: array<int, array{node: DOMElement, start: int, end: int, text: string}>, match_start: int, match_end: int}> $matches */
        $matches = [];

        foreach ($entries as $entry) {
            $doc = $this->loadXmlEntry($zip, $loadedDocs, $entry);
            $xpath = new DOMXPath($doc);
            $xpath->registerNamespace($prefix, $ns);
            $paragraphs = $xpath->query("//{$prefix}:{$paraTag}");
            if (!$paragraphs) {
                continue;
            }
            foreach ($paragraphs as $para) {
                if (!$para instanceof DOMElement) {
                    continue;
                }
                $runs = $this->collectParagraphTextNodes($para, $ns, $paraTag, $textTag);
                if (empty($runs)) {
                    continue;
                }
                $fullText = '';
                foreach ($runs as $r) {
                    $fullText .= $r['text'];
                }
                if ($fullText === '') {
                    continue;
                }
                $searchOffset = 0;
                while (($pos = mb_strpos($fullText, $oldText, $searchOffset, 'UTF-8')) !== false) {
                    $matches[] = [
                        'entry' => $entry,
                        'para' => $para,
                        'runs' => $runs,
                        'match_start' => $pos,
                        'match_end' => $pos + $oldLen,
                    ];
                    $searchOffset = $pos + $oldLen;
                }
            }
        }

        $total = count($matches);
        if ($total === 0) {
            $snippet = mb_strlen($oldText, 'UTF-8') > 40 ? mb_substr($oldText, 0, 40, 'UTF-8') . '…' : $oldText;
            throw new AiFileException(
                AiFileException::PATCH_NOT_MATCHED,
                "{$opLabel} 未找到匹配文本「{$snippet}」（请先 read 核对原文，注意不可跨段落匹配）"
            );
        }

        if (!$replaceAll) {
            if ($occurrence > 0) {
                if ($occurrence > $total) {
                    throw new AiFileException(
                        AiFileException::PATCH_NOT_MATCHED,
                        "{$opLabel} 指定的 occurrence={$occurrence} 超出匹配总数（共 {$total} 处）"
                    );
                }
                $selected = [$matches[$occurrence - 1]];
            } elseif ($total > 1) {
                throw new AiFileException(
                    AiFileException::PATCH_NOT_MATCHED,
                    "{$opLabel} 匹配到 {$total} 处，请扩大 old_text 上下文、传 occurrence（1..{$total}）或设置 replace_all=true"
                );
            } else {
                $selected = [$matches[0]];
            }
        } else {
            $selected = $matches;
        }

        // 按段落分组并在段落内从后往前替换，避免同段落多次替换坐标偏移
        $changedEntries = [];
        /** @var array<int, array<int, array{entry: string, para: DOMElement, match_start: int, match_end: int}>> $byPara */
        $byPara = [];
        foreach ($selected as $item) {
            $pid = spl_object_id($item['para']);
            $byPara[$pid][] = [
                'entry' => $item['entry'],
                'para' => $item['para'],
                'match_start' => $item['match_start'],
                'match_end' => $item['match_end'],
            ];
            $changedEntries[$item['entry']] = true;
        }

        foreach ($byPara as $group) {
            usort($group, fn ($a, $b) => $b['match_start'] <=> $a['match_start']);
            foreach ($group as $hit) {
                $runs = $this->collectParagraphTextNodes($hit['para'], $ns, $paraTag, $textTag);
                $this->applyRunReplacement($runs, $hit['match_start'], $hit['match_end'], $newText);
            }
        }

        return array_keys($changedEntries);
    }

    /**
     * 仅收集直属于当前段落的文本节点（排除嵌套表格/文本框内子段落的文本节点）
     *
     * @return array<int, array{node: DOMElement, start: int, end: int, text: string}>
     */
    private function collectParagraphTextNodes(DOMElement $para, string $ns, string $paraTag, string $textTag): array
    {
        $nodes = $para->getElementsByTagNameNS($ns, $textTag);
        $runs = [];
        $offset = 0;
        foreach ($nodes as $node) {
            if (!$node instanceof DOMElement) {
                continue;
            }
            if ($this->nearestAncestorByTag($node, $ns, $paraTag) !== $para) {
                continue;
            }
            $text = (string) $node->nodeValue;
            $len = mb_strlen($text, 'UTF-8');
            $runs[] = [
                'node' => $node,
                'start' => $offset,
                'end' => $offset + $len,
                'text' => $text,
            ];
            $offset += $len;
        }
        return $runs;
    }

    private function nearestAncestorByTag(DOMNode $node, string $ns, string $localName): ?DOMElement
    {
        $cur = $node->parentNode;
        while ($cur !== null) {
            if ($cur instanceof DOMElement && $cur->localName === $localName && $cur->namespaceURI === $ns) {
                return $cur;
            }
            $cur = $cur->parentNode;
        }
        return null;
    }

    /**
     * 将 [matchStart, matchEnd) 区间替换为 $newText，保留首 Run 原有样式节点结构
     *
     * @param array<int, array{node: DOMElement, start: int, end: int, text: string}> $runs
     */
    private function applyRunReplacement(array $runs, int $matchStart, int $matchEnd, string $newText): void
    {
        $affected = [];
        foreach ($runs as $run) {
            if ($run['end'] <= $matchStart || $run['start'] >= $matchEnd) {
                continue;
            }
            $affected[] = $run;
        }
        if (empty($affected)) {
            return;
        }

        $first = $affected[0];
        $last = $affected[count($affected) - 1];
        $prefix = mb_substr($first['text'], 0, max(0, $matchStart - $first['start']), 'UTF-8');
        $suffix = mb_substr($last['text'], max(0, $matchEnd - $last['start']), null, 'UTF-8');

        if (count($affected) === 1) {
            $this->setTextNodeValue($first['node'], $prefix . $newText . $suffix);
            return;
        }

        $this->setTextNodeValue($first['node'], $prefix . $newText);
        for ($i = 1; $i < count($affected) - 1; $i++) {
            $this->setTextNodeValue($affected[$i]['node'], '');
        }
        $this->setTextNodeValue($last['node'], $suffix);
    }

    private function setTextNodeValue(DOMElement $node, string $value): void
    {
        while ($node->firstChild !== null) {
            $node->removeChild($node->firstChild);
        }
        if ($value !== '' && $node->ownerDocument !== null) {
            $node->appendChild($node->ownerDocument->createTextNode($value));
        }
        if ($value !== '' && preg_match('/^\s|\s$/u', $value)) {
            $node->setAttributeNS(self::NS_XML, 'xml:space', 'preserve');
        }
    }

    /**
     * 在 Word <w:body> 末尾（<w:sectPr> 之前）追加合法段落，不破坏页面设置
     */
    private function appendWordParagraph(DOMDocument $doc, string $text, string $style): void
    {
        $xpath = new DOMXPath($doc);
        $xpath->registerNamespace('w', self::NS_W);
        $body = $xpath->query('/w:document/w:body')->item(0);
        if (!$body instanceof DOMElement) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'Word 文档缺少 <w:body> 节点');
        }

        $lines = preg_split('/\r\n|\r|\n/', $text) ?: [$text];
        $sectPr = null;
        for ($child = $body->lastChild; $child !== null; $child = $child->previousSibling) {
            if ($child instanceof DOMElement && $child->localName === 'sectPr' && $child->namespaceURI === self::NS_W) {
                $sectPr = $child;
                break;
            }
        }

        $headingSize = match ($style) {
            'heading1' => '32', // 16pt
            'heading2' => '28', // 14pt
            'heading3' => '24', // 12pt
            default => null,
        };

        foreach ($lines as $line) {
            $p = $doc->createElementNS(self::NS_W, 'w:p');
            $r = $doc->createElementNS(self::NS_W, 'w:r');
            if ($headingSize !== null) {
                $rPr = $doc->createElementNS(self::NS_W, 'w:rPr');
                $rPr->appendChild($doc->createElementNS(self::NS_W, 'w:b'));
                $sz = $doc->createElementNS(self::NS_W, 'w:sz');
                $sz->setAttributeNS(self::NS_W, 'w:val', $headingSize);
                $rPr->appendChild($sz);
                $r->appendChild($rPr);
            }
            $t = $doc->createElementNS(self::NS_W, 'w:t');
            $displayLine = $style === 'list' ? '• ' . ltrim($line, "•-* \t") : $line;
            $this->setTextNodeValue($t, $displayLine);
            $r->appendChild($t);
            $p->appendChild($r);

            if ($sectPr !== null) {
                $body->insertBefore($p, $sectPr);
            } else {
                $body->appendChild($p);
            }
        }
    }
}
