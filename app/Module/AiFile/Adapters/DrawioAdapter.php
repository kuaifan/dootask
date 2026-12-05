<?php

namespace App\Module\AiFile\Adapters;

use App\Models\File;
use App\Module\AiFile\AiFileException;
use App\Module\AiFile\DocumentConverter;
use DOMDocument;
use DOMElement;
use DOMXPath;

/**
 * 流程图适配器（type = drawio，mxGraph XML）
 * - 自动兼容明文 <mxGraphModel> 与 draw.io 压缩（deflate + base64 + urlencode）<diagram> 内容
 * - 默认提供紧凑的节点/连线摘要视图（大幅压缩 XML token）
 * - 支持增量节点/连线 Patch（update_cell/add_node/add_edge/delete_cell）
 * - 支持原样 XML 校验写入与 Mermaid flowchart → 标准 mxGraph XML 自动布局生成
 */
class DrawioAdapter implements FileAdapterInterface
{
    public const MAX_CONTENT_BYTES = 2 * 1024 * 1024;
    private const MAX_OPS = 50;

    public function capabilities(File $file, int $permission): array
    {
        return $permission >= 1
            ? ['read', 'patch', 'write', 'rollback']
            : ['read'];
    }

    public function outline(File $file, string $rawContent, array $options = []): array
    {
        $pages = $this->extractPages($rawContent);
        $summaryPages = [];
        $allNodes = [];
        $allEdges = [];

        foreach ($pages as $page) {
            $summaryPages[] = [
                'id' => $page['id'],
                'name' => $page['name'],
                'node_count' => count($page['nodes']),
                'edge_count' => count($page['edges']),
            ];
            foreach ($page['nodes'] as $node) {
                if (count($allNodes) < 100) {
                    $allNodes[] = array_merge(['page_id' => $page['id']], $node);
                }
            }
            foreach ($page['edges'] as $edge) {
                if (count($allEdges) < 150) {
                    $allEdges[] = array_merge(['page_id' => $page['id']], $edge);
                }
            }
        }

        return [
            'format' => 'drawio',
            'pages' => $summaryPages,
            'nodes' => $allNodes,
            'edges' => $allEdges,
        ];
    }

    public function read(File $file, string $rawContent, array $options = []): array
    {
        $view = strtolower(trim((string) ($options['view'] ?? 'default')));

        if ($view === 'xml' || $view === 'raw') {
            $offset = max(0, intval($options['offset'] ?? 0));
            $limit = max(1, min(50000, intval($options['limit'] ?? 50000)));
            $totalChars = mb_strlen($rawContent);
            $slice = $offset >= $totalChars ? '' : mb_substr($rawContent, $offset, $limit);
            return [
                'view' => 'xml',
                'range' => [
                    'offset' => $offset,
                    'limit' => $limit,
                    'total_chars' => $totalChars,
                    'has_more' => ($offset + mb_strlen($slice)) < $totalChars,
                ],
                'content' => $slice,
                'warnings' => [],
            ];
        }

        if (!in_array($view, ['default', 'summary'], true)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "流程图不支持 view={$view}");
        }

        $pageId = trim((string) ($options['page_id'] ?? ''));
        $pages = $this->extractPages($rawContent);
        if ($pageId !== '') {
            $pages = array_values(array_filter($pages, fn (array $p) => $p['id'] === $pageId));
            if (empty($pages)) {
                throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "未找到流程图页面 {$pageId}");
            }
        }

        $text = $this->formatPagesSummary($pages);
        return [
            'view' => 'summary',
            'range' => [
                'pages' => count($pages),
                'has_more' => false,
            ],
            'content' => $text,
            'warnings' => [],
        ];
    }

    public function patch(File $file, string $rawContent, array $operations): array
    {
        if (empty($operations)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'operations 不能为空');
        }
        if (count($operations) > self::MAX_OPS) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '单次最多支持 ' . self::MAX_OPS . ' 条流程图操作');
        }

        $beforeSummary = $this->formatPagesSummary($this->extractPages($rawContent));
        $dom = $this->loadEditableXml($rawContent);
        $xpath = new DOMXPath($dom);

        // 定位首个页面的 <root> 容器
        $rootEl = $xpath->query('//mxGraphModel/root')->item(0);
        if (!($rootEl instanceof DOMElement)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '无法解析流程图 <mxGraphModel><root> 结构');
        }

        $existingIds = [];
        $maxY = 40;
        foreach ($xpath->query('.//mxCell', $rootEl) ?: [] as $cell) {
            if ($cell instanceof DOMElement) {
                $cid = $cell->getAttribute('id');
                if ($cid !== '') {
                    $existingIds[$cid] = true;
                }
                $geom = $xpath->query('./mxGeometry', $cell)->item(0);
                if ($geom instanceof DOMElement && $geom->hasAttribute('y')) {
                    $maxY = max($maxY, intval($geom->getAttribute('y')) + intval($geom->getAttribute('height') ?: 60));
                }
            }
        }

        foreach ($operations as $idx => $op) {
            $type = strtolower(trim((string) ($op['op'] ?? '')));
            switch ($type) {
                case 'drawio_update_cell':
                    $cellId = trim((string) ($op['cell_id'] ?? ''));
                    if ($cellId === '' || !array_key_exists('label', $op)) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 drawio_update_cell 缺少 cell_id 或 label");
                    }
                    $cell = $this->findCellById($xpath, $rootEl, $cellId);
                    if (!$cell) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条未找到图元 {$cellId}", ['op_index' => $idx]);
                    }
                    $cell->setAttribute('value', (string) $op['label']);
                    break;

                case 'drawio_add_node':
                    $label = trim((string) ($op['label'] ?? ''));
                    if ($label === '') {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 drawio_add_node 缺少 label");
                    }
                    $newId = trim((string) ($op['id'] ?? ''));
                    if ($newId === '' || isset($existingIds[$newId])) {
                        $newId = $this->nextCellId($existingIds);
                    }
                    $existingIds[$newId] = true;

                    $shape = strtolower(trim((string) ($op['shape'] ?? 'rounded')));
                    $width = max(40, intval($op['width'] ?? 140));
                    $height = max(30, intval($op['height'] ?? 60));
                    $x = isset($op['x']) ? intval($op['x']) : 120;
                    $y = isset($op['y']) ? intval($op['y']) : ($maxY + 40);
                    $maxY = max($maxY, $y + $height);

                    $cell = $dom->createElement('mxCell');
                    $cell->setAttribute('id', $newId);
                    $cell->setAttribute('value', $label);
                    $cell->setAttribute('style', $this->styleForShape($shape));
                    $cell->setAttribute('vertex', '1');
                    $cell->setAttribute('parent', '1');

                    $geom = $dom->createElement('mxGeometry');
                    $geom->setAttribute('x', (string) $x);
                    $geom->setAttribute('y', (string) $y);
                    $geom->setAttribute('width', (string) $width);
                    $geom->setAttribute('height', (string) $height);
                    $geom->setAttribute('as', 'geometry');
                    $cell->appendChild($geom);
                    $rootEl->appendChild($cell);
                    break;

                case 'drawio_add_edge':
                    $source = trim((string) ($op['source'] ?? ''));
                    $target = trim((string) ($op['target'] ?? ''));
                    if ($source === '' || $target === '') {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 drawio_add_edge 缺少 source 或 target");
                    }
                    if (!isset($existingIds[$source]) || !isset($existingIds[$target])) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条连线引用的节点不存在（source={$source}, target={$target}）", ['op_index' => $idx]);
                    }
                    $edgeId = $this->nextCellId($existingIds);
                    $existingIds[$edgeId] = true;

                    $edgeStyle = trim((string) ($op['style'] ?? ''));
                    if ($edgeStyle === '') {
                        $edgeStyle = $this->resolveEdgeStyle($xpath, $rootEl, $source, $target);
                    }

                    $edge = $dom->createElement('mxCell');
                    $edge->setAttribute('id', $edgeId);
                    $edge->setAttribute('value', (string) ($op['label'] ?? ''));
                    $edge->setAttribute('style', $edgeStyle);
                    $edge->setAttribute('edge', '1');
                    $edge->setAttribute('parent', '1');
                    $edge->setAttribute('source', $source);
                    $edge->setAttribute('target', $target);

                    $geom = $dom->createElement('mxGeometry');
                    $geom->setAttribute('relative', '1');
                    $geom->setAttribute('as', 'geometry');
                    $edge->appendChild($geom);
                    $rootEl->appendChild($edge);
                    break;

                case 'drawio_delete_cell':
                    $cellId = trim((string) ($op['cell_id'] ?? ''));
                    if ($cellId === '' || $cellId === '0' || $cellId === '1') {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 drawio_delete_cell cell_id 无效");
                    }
                    $cell = $this->findCellById($xpath, $rootEl, $cellId);
                    if (!$cell) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条未找到图元 {$cellId}", ['op_index' => $idx]);
                    }
                    $rootEl->removeChild($cell);
                    unset($existingIds[$cellId]);
                    // 同步移除关联的悬空连线
                    foreach ($xpath->query('.//mxCell[@edge="1"]', $rootEl) ?: [] as $edgeEl) {
                        if ($edgeEl instanceof DOMElement
                            && ($edgeEl->getAttribute('source') === $cellId || $edgeEl->getAttribute('target') === $cellId)) {
                            $rootEl->removeChild($edgeEl);
                        }
                    }
                    break;

                default:
                    throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条流程图操作不支持 op={$type}");
            }
        }

        $xml = $this->serializeXml($dom);
        $afterSummary = $this->formatPagesSummary($this->extractPages($xml));

        return [
            'raw_content' => $xml,
            'plain_text' => self::extractPlainText($xml),
            'applied_ops' => count($operations),
            'diff' => DocumentConverter::unifiedDiff($beforeSummary, $afterSummary),
            'warnings' => [],
        ];
    }

    public function write(File $file, string $rawContent, string $inputFormat, string $newContent): array
    {
        $format = strtolower(trim($inputFormat));
        $beforeSummary = $this->formatPagesSummary($this->extractPages($rawContent));

        if ($format === 'mermaid') {
            $xml = $this->mermaidFlowchartToDrawioXml($newContent, $file->name ?: 'Page-1');
        } elseif (in_array($format, ['drawio_xml', 'xml', 'raw'], true)) {
            $xml = $this->validateAndNormalizeXml($newContent);
        } else {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "流程图仅支持 drawio_xml/xml/mermaid 格式写入，收到 {$inputFormat}");
        }

        $afterSummary = $this->formatPagesSummary($this->extractPages($xml));
        return [
            'raw_content' => $xml,
            'plain_text' => self::extractPlainText($xml),
            'diff' => DocumentConverter::unifiedDiff($beforeSummary, $afterSummary),
            'warnings' => [],
        ];
    }

    /**
     * 提取流程图所有页面与节点的纯文本（供 ManticoreFile 索引复用）
     */
    public static function extractPlainText(string $rawXml): string
    {
        if (trim($rawXml) === '') {
            return '';
        }
        $adapter = new self();
        $pages = $adapter->extractPages($rawXml);
        $parts = [];
        foreach ($pages as $page) {
            if ($page['name'] !== '' && $page['name'] !== 'Page-1') {
                $parts[] = $page['name'];
            }
            foreach ($page['nodes'] as $node) {
                if ($node['label'] !== '') {
                    $parts[] = $node['label'];
                }
            }
            foreach ($page['edges'] as $edge) {
                if ($edge['label'] !== '') {
                    $parts[] = $edge['label'];
                }
            }
        }
        return implode("\n", $parts);
    }

    /**
     * 将简化 Mermaid flowchart（TD/TB/LR/RL/BT）转换为带自动分层排版的合法 mxGraph XML
     */
    public function mermaidFlowchartToDrawioXml(string $mermaid, string $pageName = 'Page-1'): string
    {
        $lines = DocumentConverter::splitLines($mermaid);
        $direction = 'TD';
        /** @var array<string, array{id: string, label: string, shape: string}> $nodes */
        $nodes = [];
        /** @var array<int, array{source: string, target: string, label: string}> $edges */
        $edges = [];

        foreach ($lines as $rawLine) {
            $line = trim($rawLine);
            if ($line === '' || str_starts_with($line, '%%') || str_starts_with($line, '```')) {
                continue;
            }
            if (preg_match('/^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/i', $line, $m)) {
                $direction = strtoupper($m[1]);
                continue;
            }
            if (preg_match('/^(?:subgraph|end|classDef|class|style|linkStyle)\b/i', $line)) {
                continue;
            }

            // 解析连线：支持 A[文案] -->|标签| B{判断}、A -- 标签 --> B、A --> B、A -.-> B
            if (preg_match('/^(.+?)\s*(?:--+>\s*\|([^|]+)\||--\s+([^->]+?)\s+-->|[-=.]+>+)\s*(.+)$/', $line, $m)) {
                $left = $this->parseMermaidNodeToken(trim($m[1]));
                $right = $this->parseMermaidNodeToken(trim($m[4]));
                $edgeLabel = trim($m[2] !== '' ? $m[2] : ($m[3] ?? ''));
                if ($left !== null && $right !== null) {
                    $this->registerMermaidNode($nodes, $left);
                    $this->registerMermaidNode($nodes, $right);
                    $edges[] = ['source' => $left['id'], 'target' => $right['id'], 'label' => $edgeLabel];
                    continue;
                }
            }

            // 独立节点声明
            $single = $this->parseMermaidNodeToken($line);
            if ($single !== null) {
                $this->registerMermaidNode($nodes, $single);
            }
        }

        if (empty($nodes)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'Mermaid 内容中未识别到有效流程图节点（支持 flowchart/graph 语法）');
        }

        // BFS 拓扑分层计算自动布局坐标
        $inDegree = array_fill_keys(array_keys($nodes), 0);
        $adj = array_fill_keys(array_keys($nodes), []);
        foreach ($edges as $edge) {
            $adj[$edge['source']][] = $edge['target'];
            $inDegree[$edge['target']] = ($inDegree[$edge['target']] ?? 0) + 1;
        }

        $rank = [];
        $queue = [];
        foreach ($inDegree as $id => $deg) {
            if ($deg === 0) {
                $rank[$id] = 0;
                $queue[] = $id;
            }
        }
        if (empty($queue)) {
            $firstId = array_key_first($nodes);
            $rank[$firstId] = 0;
            $queue[] = $firstId;
        }

        while (!empty($queue)) {
            $curr = array_shift($queue);
            foreach ($adj[$curr] as $next) {
                $candidateRank = ($rank[$curr] ?? 0) + 1;
                if (!isset($rank[$next])) {
                    $rank[$next] = $candidateRank;
                    $queue[] = $next;
                }
            }
        }
        foreach (array_keys($nodes) as $id) {
            if (!isset($rank[$id])) {
                $rank[$id] = 0;
            }
        }

        $layers = [];
        foreach ($rank as $id => $r) {
            $layers[$r][] = $id;
        }
        ksort($layers);

        $horizontal = in_array($direction, ['LR', 'RL'], true);
        $dom = $this->createBlankDocument($pageName);
        $xpath = new DOMXPath($dom);
        /** @var DOMElement $rootEl */
        $rootEl = $xpath->query('//mxGraphModel/root')->item(0);

        $idMap = [];
        $seq = 2;
        foreach ($layers as $layerIdx => $layerIds) {
            foreach ($layerIds as $posIdx => $nodeKey) {
                $node = $nodes[$nodeKey];
                $cellId = 'n' . ($seq++);
                $idMap[$nodeKey] = $cellId;

                $width = $node['shape'] === 'diamond' ? 140 : 150;
                $height = $node['shape'] === 'diamond' ? 80 : 60;
                $x = $horizontal ? (80 + $layerIdx * 230) : (80 + $posIdx * 210);
                $y = $horizontal ? (80 + $posIdx * 120) : (60 + $layerIdx * 130);

                $cell = $dom->createElement('mxCell');
                $cell->setAttribute('id', $cellId);
                $cell->setAttribute('value', $node['label']);
                $cell->setAttribute('style', $this->styleForShape($node['shape']));
                $cell->setAttribute('vertex', '1');
                $cell->setAttribute('parent', '1');

                $geom = $dom->createElement('mxGeometry');
                $geom->setAttribute('x', (string) $x);
                $geom->setAttribute('y', (string) $y);
                $geom->setAttribute('width', (string) $width);
                $geom->setAttribute('height', (string) $height);
                $geom->setAttribute('as', 'geometry');
                $cell->appendChild($geom);
                $rootEl->appendChild($cell);
            }
        }

        foreach ($edges as $edge) {
            $src = $idMap[$edge['source']] ?? null;
            $tgt = $idMap[$edge['target']] ?? null;
            if (!$src || !$tgt) {
                continue;
            }
            $edgeEl = $dom->createElement('mxCell');
            $edgeEl->setAttribute('id', 'e' . ($seq++));
            $edgeEl->setAttribute('value', $edge['label']);
            $edgeEl->setAttribute('style', 'edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;');
            $edgeEl->setAttribute('edge', '1');
            $edgeEl->setAttribute('parent', '1');
            $edgeEl->setAttribute('source', $src);
            $edgeEl->setAttribute('target', $tgt);

            $geom = $dom->createElement('mxGeometry');
            $geom->setAttribute('relative', '1');
            $geom->setAttribute('as', 'geometry');
            $edgeEl->appendChild($geom);
            $rootEl->appendChild($edgeEl);
        }

        return $this->serializeXml($dom);
    }

    /**
     * @return array{id: string, label: string, shape: string}|null
     */
    private function parseMermaidNodeToken(string $token): ?array
    {
        $token = rtrim(trim($token), ';');
        if ($token === '') {
            return null;
        }
        $patterns = [
            '/^([A-Za-z0-9_]+)\s*\[\((.+)\)\]$/' => 'cylinder',
            '/^([A-Za-z0-9_]+)\s*\(\((.+)\)\)$/' => 'ellipse',
            '/^([A-Za-z0-9_]+)\s*\{(.+)\}$/' => 'diamond',
            '/^([A-Za-z0-9_]+)\s*\((.+)\)$/' => 'rounded',
            '/^([A-Za-z0-9_]+)\s*\[(.+)\]$/' => 'rect',
        ];
        foreach ($patterns as $regex => $shape) {
            if (preg_match($regex, $token, $m)) {
                $label = trim($m[2], " \t\"'");
                return ['id' => $m[1], 'label' => $label !== '' ? $label : $m[1], 'shape' => $shape];
            }
        }
        if (preg_match('/^[A-Za-z0-9_]+$/', $token)) {
            return ['id' => $token, 'label' => $token, 'shape' => 'rounded'];
        }
        return null;
    }

    /**
     * @param array<string, array{id: string, label: string, shape: string}> $nodes
     * @param array{id: string, label: string, shape: string} $parsed
     */
    private function registerMermaidNode(array &$nodes, array $parsed): void
    {
        $id = $parsed['id'];
        if (!isset($nodes[$id])) {
            $nodes[$id] = $parsed;
            return;
        }
        // 后出现带显式标签的声明优先覆盖纯 ID 占位
        if ($nodes[$id]['label'] === $id && $parsed['label'] !== $id) {
            $nodes[$id] = $parsed;
        }
    }

    /**
     * @return array<int, array{id: string, name: string, nodes: array<int, array<string, string>>, edges: array<int, array<string, string>>}>
     */
    private function extractPages(string $rawXml): array
    {
        if (trim($rawXml) === '') {
            return [];
        }
        $dom = $this->parseXmlSafe($rawXml);
        if (!$dom) {
            return [];
        }

        $xpath = new DOMXPath($dom);
        $diagrams = $xpath->query('/mxfile/diagram');
        $pages = [];

        if ($diagrams && $diagrams->length > 0) {
            foreach ($diagrams as $idx => $diagram) {
                if (!($diagram instanceof DOMElement)) {
                    continue;
                }
                $pageId = $diagram->getAttribute('id') ?: ('page-' . ($idx + 1));
                $pageName = $diagram->getAttribute('name') ?: ('Page-' . ($idx + 1));
                $modelDom = $this->extractDiagramModelDom($diagram);
                $parsed = $modelDom ? $this->extractCellsFromModel($modelDom) : ['nodes' => [], 'edges' => []];
                $pages[] = [
                    'id' => $pageId,
                    'name' => $pageName,
                    'nodes' => $parsed['nodes'],
                    'edges' => $parsed['edges'],
                ];
            }
            return $pages;
        }

        // 裸 <mxGraphModel>
        $parsed = $this->extractCellsFromModel($dom);
        return [[
            'id' => 'page-1',
            'name' => 'Page-1',
            'nodes' => $parsed['nodes'],
            'edges' => $parsed['edges'],
        ]];
    }

    private function extractDiagramModelDom(DOMElement $diagram): ?DOMDocument
    {
        foreach ($diagram->childNodes as $child) {
            if ($child instanceof DOMElement && $child->tagName === 'mxGraphModel') {
                $doc = new DOMDocument('1.0', 'UTF-8');
                $doc->appendChild($doc->importNode($child, true));
                return $doc;
            }
        }
        // 兼容 draw.io 默认的 base64 + raw deflate + urlencode 编码
        $encoded = trim($diagram->textContent);
        if ($encoded === '') {
            return null;
        }
        $decoded = base64_decode($encoded, true);
        if ($decoded === false) {
            return null;
        }
        $inflated = @gzinflate($decoded);
        if ($inflated === false) {
            return null;
        }
        $xml = rawurldecode($inflated);
        return $this->parseXmlSafe($xml);
    }

    /**
     * @return array{nodes: array<int, array<string, string>>, edges: array<int, array<string, string>>}
     */
    private function extractCellsFromModel(DOMDocument $modelDom): array
    {
        $xpath = new DOMXPath($modelDom);
        $nodes = [];
        $edges = [];

        foreach ($xpath->query('//mxCell') ?: [] as $cell) {
            if (!($cell instanceof DOMElement)) {
                continue;
            }
            $id = $cell->getAttribute('id');
            if ($id === '0' || $id === '1') {
                continue;
            }
            $label = trim(preg_replace('/\s+/', ' ', html_entity_decode(strip_tags($cell->getAttribute('value')), ENT_QUOTES | ENT_HTML5, 'UTF-8')) ?? '');
            if ($cell->getAttribute('edge') === '1') {
                $edges[] = [
                    'id' => $id,
                    'source' => $cell->getAttribute('source'),
                    'target' => $cell->getAttribute('target'),
                    'label' => $label,
                ];
            } elseif ($cell->getAttribute('vertex') === '1') {
                $nodes[] = [
                    'id' => $id,
                    'label' => $label,
                    'shape' => $this->detectShape($cell->getAttribute('style')),
                ];
            }
        }

        return ['nodes' => $nodes, 'edges' => $edges];
    }

    /**
     * @param array<int, array{id: string, name: string, nodes: array<int, array<string, string>>, edges: array<int, array<string, string>>}> $pages
     */
    private function formatPagesSummary(array $pages): string
    {
        if (empty($pages)) {
            return '(空白流程图)';
        }
        $lines = [];
        foreach ($pages as $page) {
            $lines[] = "## Page: {$page['name']} [{$page['id']}]";
            $lines[] = '### Nodes';
            foreach ($page['nodes'] as $node) {
                $lines[] = "- [{$node['id']}] ({$node['shape']}) {$node['label']}";
            }
            if (!empty($page['edges'])) {
                $lines[] = '### Edges';
                foreach ($page['edges'] as $edge) {
                    $label = $edge['label'] !== '' ? " : {$edge['label']}" : '';
                    $lines[] = "- [{$edge['id']}] {$edge['source']} -> {$edge['target']}{$label}";
                }
            }
            $lines[] = '';
        }
        return trim(implode("\n", $lines));
    }

    private function loadEditableXml(string $rawXml): DOMDocument
    {
        if (trim($rawXml) === '') {
            return $this->createBlankDocument();
        }
        $dom = $this->parseXmlSafe($rawXml);
        if (!$dom) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '当前流程图 XML 解析失败');
        }
        $xpath = new DOMXPath($dom);
        if ($xpath->query('//mxGraphModel/root')->length > 0) {
            return $dom;
        }
        // 首个 diagram 为压缩态时原地解压为标准明文 <mxGraphModel> 以便精准编辑
        $diagram = $xpath->query('/mxfile/diagram')->item(0);
        if ($diagram instanceof DOMElement) {
            $modelDom = $this->extractDiagramModelDom($diagram);
            if ($modelDom && $modelDom->documentElement) {
                $diagram->textContent = '';
                $diagram->appendChild($dom->importNode($modelDom->documentElement, true));
                return $dom;
            }
        }
        return $this->createBlankDocument();
    }

    private function validateAndNormalizeXml(string $xml): string
    {
        $trimmed = trim($xml);
        if ($trimmed === '') {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '流程图 XML 内容不能为空');
        }
        if (preg_match('/<script\b/i', $trimmed)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '流程图 XML 禁止包含 script 标签');
        }
        $dom = $this->parseXmlSafe($trimmed);
        if (!$dom || !$dom->documentElement) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '流程图 XML 语法无效');
        }
        $rootName = $dom->documentElement->tagName;
        if ($rootName === 'mxGraphModel') {
            $wrapped = $this->createBlankDocument();
            $xpath = new DOMXPath($wrapped);
            /** @var DOMElement $diagram */
            $diagram = $xpath->query('/mxfile/diagram')->item(0);
            while ($diagram->firstChild) {
                $diagram->removeChild($diagram->firstChild);
            }
            $diagram->appendChild($wrapped->importNode($dom->documentElement, true));
            return $this->serializeXml($wrapped);
        }
        if ($rootName !== 'mxfile') {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "流程图 XML 根节点必须为 mxfile 或 mxGraphModel，收到 {$rootName}");
        }
        return $this->serializeXml($dom);
    }

    private function createBlankDocument(string $pageName = 'Page-1'): DOMDocument
    {
        $dom = new DOMDocument('1.0', 'UTF-8');
        $mxfile = $dom->createElement('mxfile');
        $mxfile->setAttribute('host', 'dootask');
        $diagram = $dom->createElement('diagram');
        $diagram->setAttribute('id', 'page-1');
        $diagram->setAttribute('name', $pageName);
        $model = $dom->createElement('mxGraphModel');
        $model->setAttribute('dx', '1000');
        $model->setAttribute('dy', '600');
        $model->setAttribute('grid', '1');
        $model->setAttribute('gridSize', '10');
        $model->setAttribute('guides', '1');
        $model->setAttribute('page', '1');
        $root = $dom->createElement('root');

        $c0 = $dom->createElement('mxCell');
        $c0->setAttribute('id', '0');
        $c1 = $dom->createElement('mxCell');
        $c1->setAttribute('id', '1');
        $c1->setAttribute('parent', '0');

        $root->appendChild($c0);
        $root->appendChild($c1);
        $model->appendChild($root);
        $diagram->appendChild($model);
        $mxfile->appendChild($diagram);
        $dom->appendChild($mxfile);
        return $dom;
    }

    private function parseXmlSafe(string $xml): ?DOMDocument
    {
        // 禁止 DOCTYPE / XXE
        if (preg_match('/<!DOCTYPE\b|<!ENTITY\b/i', $xml)) {
            return null;
        }
        $previous = libxml_use_internal_errors(true);
        $dom = new DOMDocument('1.0', 'UTF-8');
        $ok = $dom->loadXML($xml, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        return $ok ? $dom : null;
    }

    private function serializeXml(DOMDocument $dom): string
    {
        $xml = $dom->saveXML($dom->documentElement);
        if ($xml === false) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '流程图 XML 序列化失败');
        }
        if (strlen($xml) > self::MAX_CONTENT_BYTES) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '流程图内容超过 2MB 大小限制');
        }
        return $xml;
    }

    private function findCellById(DOMXPath $xpath, DOMElement $rootEl, string $cellId): ?DOMElement
    {
        foreach ($xpath->query('.//mxCell', $rootEl) ?: [] as $cell) {
            if ($cell instanceof DOMElement && $cell->getAttribute('id') === $cellId) {
                return $cell;
            }
        }
        return null;
    }

    /**
     * @param array<string, bool> $existingIds
     */
    private function nextCellId(array $existingIds): string
    {
        $seq = count($existingIds) + 2;
        while (isset($existingIds['c' . $seq])) {
            $seq++;
        }
        return 'c' . $seq;
    }

    private function resolveEdgeStyle(DOMXPath $xpath, DOMElement $rootEl, string $source, string $target): string
    {
        $base = 'edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;';
        $reverseEdge = null;
        foreach ($xpath->query('.//mxCell[@edge="1"]', $rootEl) ?: [] as $edgeEl) {
            if ($edgeEl instanceof DOMElement
                && $edgeEl->getAttribute('source') === $target
                && $edgeEl->getAttribute('target') === $source) {
                $reverseEdge = $edgeEl;
                break;
            }
        }
        if (!$reverseEdge) {
            return $base;
        }

        // 两节点之间存在往返双向连线：按相对方位自动对称错开锚点，避免走线与文字标签重叠
        $srcCenter = $this->cellCenter($xpath, $rootEl, $source);
        $tgtCenter = $this->cellCenter($xpath, $rootEl, $target);
        $dx = abs(($tgtCenter['x'] ?? 0) - ($srcCenter['x'] ?? 0));
        $dy = abs(($tgtCenter['y'] ?? 0) - ($srcCenter['y'] ?? 0));

        if ($dy >= $dx) {
            // 上下分布：左右两侧错开连线
            $srcBelow = ($srcCenter['y'] ?? 0) > ($tgtCenter['y'] ?? 0);
            $newAnchors = $srcBelow
                ? 'exitX=0.75;exitY=0;exitDx=0;exitDy=0;entryX=0.75;entryY=1;entryDx=0;entryDy=0;'
                : 'exitX=0.75;exitY=1;exitDx=0;exitDy=0;entryX=0.75;entryY=0;entryDx=0;entryDy=0;';
            $revAnchors = $srcBelow
                ? 'exitX=0.25;exitY=1;exitDx=0;exitDy=0;entryX=0.25;entryY=0;entryDx=0;entryDy=0;'
                : 'exitX=0.25;exitY=0;exitDx=0;exitDy=0;entryX=0.25;entryY=1;entryDx=0;entryDy=0;';
        } else {
            // 左右分布：上下两侧错开连线
            $srcRight = ($srcCenter['x'] ?? 0) > ($tgtCenter['x'] ?? 0);
            $newAnchors = $srcRight
                ? 'exitX=0;exitY=0.75;exitDx=0;exitDy=0;entryX=1;entryY=0.75;entryDx=0;entryDy=0;'
                : 'exitX=1;exitY=0.75;exitDx=0;exitDy=0;entryX=0;entryY=0.75;entryDx=0;entryDy=0;';
            $revAnchors = $srcRight
                ? 'exitX=1;exitY=0.25;exitDx=0;exitDy=0;entryX=0;entryY=0.25;entryDx=0;entryDy=0;'
                : 'exitX=0;exitY=0.25;exitDx=0;exitDy=0;entryX=1;entryY=0.25;entryDx=0;entryDy=0;';
        }

        $revStyle = $reverseEdge->getAttribute('style');
        if (!str_contains($revStyle, 'exitX=') && !str_contains($revStyle, 'exitY=')) {
            $revStyle = rtrim($revStyle, ';') . ';' . $revAnchors;
            $reverseEdge->setAttribute('style', $revStyle);
        }

        return $base . $newAnchors;
    }

    /**
     * @return array{x: float, y: float}|null
     */
    private function cellCenter(DOMXPath $xpath, DOMElement $rootEl, string $cellId): ?array
    {
        $cell = $this->findCellById($xpath, $rootEl, $cellId);
        if (!$cell) {
            return null;
        }
        $geom = $xpath->query('./mxGeometry', $cell)?->item(0);
        if (!$geom instanceof DOMElement) {
            return null;
        }
        $x = (float) $geom->getAttribute('x');
        $y = (float) $geom->getAttribute('y');
        $w = (float) ($geom->getAttribute('width') ?: 140);
        $h = (float) ($geom->getAttribute('height') ?: 60);
        return ['x' => $x + $w / 2, 'y' => $y + $h / 2];
    }

    private function styleForShape(string $shape): string
    {
        return match ($shape) {
            'diamond' => 'rhombus;whiteSpace=wrap;html=1;',
            'ellipse' => 'ellipse;whiteSpace=wrap;html=1;',
            'cylinder' => 'shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;size=15;',
            'rect' => 'whiteSpace=wrap;html=1;',
            default => 'rounded=1;whiteSpace=wrap;html=1;',
        };
    }

    private function detectShape(string $style): string
    {
        if (str_contains($style, 'rhombus')) {
            return 'diamond';
        }
        if (str_contains($style, 'ellipse')) {
            return 'ellipse';
        }
        if (str_contains($style, 'cylinder')) {
            return 'cylinder';
        }
        if (str_contains($style, 'rounded=1')) {
            return 'rounded';
        }
        return 'rect';
    }
}
