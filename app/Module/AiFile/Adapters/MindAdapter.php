<?php

namespace App\Module\AiFile\Adapters;

use App\Models\File;
use App\Module\AiFile\AiFileException;
use App\Module\AiFile\DocumentConverter;

/**
 * 思维导图适配器（type = mind，KityMinder JSON 结构）
 * - 默认提供带 [#node_id] 的缩进 Markdown 大纲视图，大幅降低 token 消耗
 * - 支持节点级增量 Patch（update/add_child/delete/move），不破坏未触碰节点的样式与 ID
 * - 支持 Markdown 缩进大纲 ↔ KityMinder JSON 双向转换
 */
class MindAdapter implements FileAdapterInterface
{
    public const MAX_CONTENT_BYTES = 2 * 1024 * 1024;
    private const MAX_OPS = 50;
    private const MAX_NODES = 2000;

    public function capabilities(File $file, int $permission): array
    {
        return $permission >= 1
            ? ['read', 'patch', 'write', 'rollback']
            : ['read'];
    }

    public function outline(File $file, string $rawContent, array $options = []): array
    {
        $depth = max(1, min(10, intval($options['depth'] ?? 3)));
        $doc = $this->parseDocument($rawContent, $file->name ?: '默认节点');
        $stats = $this->collectStats($doc['root']);
        $lines = [];
        $this->renderOutline($doc['root'], 0, $depth, $lines);

        return [
            'format' => 'mind',
            'root_id' => (string) ($doc['root']['data']['id'] ?? ''),
            'theme' => (string) ($doc['theme'] ?? 'fresh-blue'),
            'template' => (string) ($doc['template'] ?? 'default'),
            'total_nodes' => $stats['total_nodes'],
            'max_depth' => $stats['max_depth'],
            'tree' => implode("\n", $lines),
        ];
    }

    public function read(File $file, string $rawContent, array $options = []): array
    {
        $view = strtolower(trim((string) ($options['view'] ?? 'default')));
        $doc = $this->parseDocument($rawContent, $file->name ?: '默认节点');

        if ($view === 'json' || $view === 'raw') {
            $json = json_encode($doc, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) ?: '{}';
            $offset = max(0, intval($options['offset'] ?? 0));
            $limit = max(1, min(50000, intval($options['limit'] ?? 50000)));
            $totalChars = mb_strlen($json);
            $slice = $offset >= $totalChars ? '' : mb_substr($json, $offset, $limit);
            return [
                'view' => 'json',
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

        if (!in_array($view, ['default', 'outline', 'markdown', 'mind_outline'], true)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "思维导图不支持 view={$view}");
        }

        $depth = max(1, min(20, intval($options['depth'] ?? 20)));
        $nodeId = trim((string) ($options['node_id'] ?? ''));
        $targetNode = $doc['root'];
        if ($nodeId !== '') {
            $found = $this->findNodeById($doc['root'], $nodeId);
            if ($found === null) {
                throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "未找到导图节点 {$nodeId}");
            }
            $targetNode = $found;
        }

        $lines = [];
        $this->renderOutline($targetNode, 0, $depth, $lines);
        $text = implode("\n", $lines);

        return [
            'view' => 'mind_outline',
            'range' => [
                'node_id' => (string) ($targetNode['data']['id'] ?? ''),
                'depth' => $depth,
                'total_lines' => count($lines),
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
            throw new AiFileException(AiFileException::FORMAT_INVALID, '单次最多支持 ' . self::MAX_OPS . ' 条导图操作');
        }

        $doc = $this->parseDocument($rawContent, $file->name ?: '默认节点');
        $beforeOutline = $this->renderFullOutline($doc['root']);

        foreach ($operations as $idx => $op) {
            $type = strtolower(trim((string) ($op['op'] ?? '')));
            switch ($type) {
                case 'mind_update_node':
                    $nodeId = trim((string) ($op['node_id'] ?? ''));
                    if ($nodeId === '') {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 mind_update_node 缺少 node_id");
                    }
                    $updated = $this->mutateNodeById($doc['root'], $nodeId, function (array &$node) use ($op): void {
                        if (array_key_exists('text', $op)) {
                            $node['data']['text'] = (string) $op['text'];
                        }
                        if (array_key_exists('note', $op)) {
                            if ($op['note'] === null || $op['note'] === '') {
                                unset($node['data']['note']);
                            } else {
                                $node['data']['note'] = (string) $op['note'];
                            }
                        }
                        if (array_key_exists('priority', $op)) {
                            $p = intval($op['priority']);
                            if ($p >= 1 && $p <= 9) {
                                $node['data']['priority'] = $p;
                            } else {
                                unset($node['data']['priority']);
                            }
                        }
                        if (array_key_exists('progress', $op)) {
                            $p = intval($op['progress']);
                            if ($p >= 1 && $p <= 9) {
                                $node['data']['progress'] = $p;
                            } else {
                                unset($node['data']['progress']);
                            }
                        }
                        if (array_key_exists('resource', $op) && is_array($op['resource'])) {
                            $tags = array_values(array_filter(array_map('strval', $op['resource']), fn (string $v) => trim($v) !== ''));
                            if (empty($tags)) {
                                unset($node['data']['resource']);
                            } else {
                                $node['data']['resource'] = $tags;
                            }
                        }
                    });
                    if (!$updated) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条未找到节点 {$nodeId}", ['op_index' => $idx]);
                    }
                    break;

                case 'mind_add_child':
                    $parentId = trim((string) ($op['parent_id'] ?? ''));
                    $text = trim((string) ($op['text'] ?? ''));
                    if ($parentId === '' || $text === '') {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 mind_add_child 缺少 parent_id 或 text");
                    }
                    $newNode = $this->buildNodeFromSpec($op);
                    $insertIndex = isset($op['index']) ? intval($op['index']) : null;
                    $added = $this->mutateNodeById($doc['root'], $parentId, function (array &$parent) use ($newNode, $insertIndex): void {
                        if (!isset($parent['children']) || !is_array($parent['children'])) {
                            $parent['children'] = [];
                        }
                        if ($insertIndex !== null && $insertIndex >= 0 && $insertIndex <= count($parent['children'])) {
                            array_splice($parent['children'], $insertIndex, 0, [$newNode]);
                        } else {
                            $parent['children'][] = $newNode;
                        }
                    });
                    if (!$added) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条未找到父节点 {$parentId}", ['op_index' => $idx]);
                    }
                    break;

                case 'mind_delete_node':
                    $nodeId = trim((string) ($op['node_id'] ?? ''));
                    if ($nodeId === '') {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 mind_delete_node 缺少 node_id");
                    }
                    if (($doc['root']['data']['id'] ?? '') === $nodeId) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, '不能删除思维导图根节点');
                    }
                    $removed = $this->removeNodeById($doc['root'], $nodeId);
                    if ($removed === null) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条未找到节点 {$nodeId}", ['op_index' => $idx]);
                    }
                    break;

                case 'mind_move_node':
                    $nodeId = trim((string) ($op['node_id'] ?? ''));
                    $targetParentId = trim((string) ($op['target_parent_id'] ?? ''));
                    if ($nodeId === '' || $targetParentId === '') {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条 mind_move_node 缺少 node_id 或 target_parent_id");
                    }
                    if (($doc['root']['data']['id'] ?? '') === $nodeId) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, '不能移动思维导图根节点');
                    }
                    if ($nodeId === $targetParentId) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, '不能将节点移动到自身之下');
                    }
                    $moving = $this->findNodeById($doc['root'], $nodeId);
                    if ($moving === null) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条未找到节点 {$nodeId}", ['op_index' => $idx]);
                    }
                    if ($this->findNodeById($moving, $targetParentId) !== null) {
                        throw new AiFileException(AiFileException::FORMAT_INVALID, '不能将节点移动到自己的子节点之下');
                    }
                    if ($this->findNodeById($doc['root'], $targetParentId) === null) {
                        throw new AiFileException(AiFileException::PATCH_NOT_MATCHED, "第 {$idx} 条未找到目标父节点 {$targetParentId}", ['op_index' => $idx]);
                    }
                    $detached = $this->removeNodeById($doc['root'], $nodeId);
                    $insertIndex = isset($op['index']) ? intval($op['index']) : null;
                    $this->mutateNodeById($doc['root'], $targetParentId, function (array &$parent) use ($detached, $insertIndex): void {
                        if (!isset($parent['children']) || !is_array($parent['children'])) {
                            $parent['children'] = [];
                        }
                        if ($insertIndex !== null && $insertIndex >= 0 && $insertIndex <= count($parent['children'])) {
                            array_splice($parent['children'], $insertIndex, 0, [$detached]);
                        } else {
                            $parent['children'][] = $detached;
                        }
                    });
                    break;

                default:
                    throw new AiFileException(AiFileException::FORMAT_INVALID, "第 {$idx} 条导图操作不支持 op={$type}");
            }
        }

        $stats = $this->collectStats($doc['root']);
        if ($stats['total_nodes'] > self::MAX_NODES) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '思维导图节点数超过上限（' . self::MAX_NODES . '）');
        }

        $encoded = $this->encodeDocument($doc);
        $afterOutline = $this->renderFullOutline($doc['root']);

        return [
            'raw_content' => $encoded,
            'plain_text' => self::extractPlainText($encoded),
            'applied_ops' => count($operations),
            'diff' => DocumentConverter::unifiedDiff($beforeOutline, $afterOutline),
            'warnings' => [],
        ];
    }

    public function write(File $file, string $rawContent, string $inputFormat, string $newContent): array
    {
        $format = strtolower(trim($inputFormat));
        $existing = $this->parseDocument($rawContent, $file->name ?: '默认节点');
        $beforeOutline = $this->renderFullOutline($existing['root']);

        if (in_array($format, ['mind_outline', 'markdown', 'md', 'outline'], true)) {
            $root = $this->parseOutlineToTree($newContent, $file->name ?: '默认节点');
            $doc = [
                'root' => $root,
                'theme' => (string) ($existing['theme'] ?? 'fresh-blue'),
                'template' => (string) ($existing['template'] ?? 'default'),
            ];
        } elseif (in_array($format, ['mind_json', 'json', 'raw'], true)) {
            $decoded = json_decode($newContent, true);
            if (!is_array($decoded) || !isset($decoded['root']) || !is_array($decoded['root'])) {
                throw new AiFileException(AiFileException::FORMAT_INVALID, '导图 JSON 格式无效，必须包含 root 对象');
            }
            $doc = $this->normalizeDocument($decoded, $file->name ?: '默认节点');
        } else {
            throw new AiFileException(AiFileException::FORMAT_INVALID, "思维导图仅支持 mind_outline/markdown/mind_json 格式写入，收到 {$inputFormat}");
        }

        $stats = $this->collectStats($doc['root']);
        if ($stats['total_nodes'] > self::MAX_NODES) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '思维导图节点数超过上限（' . self::MAX_NODES . '）');
        }

        $encoded = $this->encodeDocument($doc);
        $afterOutline = $this->renderFullOutline($doc['root']);

        return [
            'raw_content' => $encoded,
            'plain_text' => self::extractPlainText($encoded),
            'diff' => DocumentConverter::unifiedDiff($beforeOutline, $afterOutline),
            'warnings' => [],
        ];
    }

    /**
     * 提取思维导图纯文本（供 ManticoreFile 搜索索引与只读摘要复用）
     */
    public static function extractPlainText(string $rawJson): string
    {
        $decoded = json_decode($rawJson, true);
        if (!is_array($decoded) || !isset($decoded['root']) || !is_array($decoded['root'])) {
            return '';
        }
        $parts = [];
        $walk = function (array $node) use (&$walk, &$parts): void {
            $data = is_array($node['data'] ?? null) ? $node['data'] : [];
            $text = trim((string) ($data['text'] ?? ''));
            if ($text !== '') {
                $parts[] = $text;
            }
            $note = trim((string) ($data['note'] ?? ''));
            if ($note !== '') {
                $parts[] = $note;
            }
            foreach (is_array($node['children'] ?? null) ? $node['children'] : [] as $child) {
                if (is_array($child)) {
                    $walk($child);
                }
            }
        };
        $walk($decoded['root']);
        return implode("\n", $parts);
    }

    /**
     * @return array<string, mixed>
     */
    private function parseDocument(string $rawContent, string $defaultText): array
    {
        $decoded = trim($rawContent) !== '' ? json_decode($rawContent, true) : null;
        if (!is_array($decoded) || !isset($decoded['root']) || !is_array($decoded['root'])) {
            return [
                'root' => $this->makeNode($defaultText),
                'theme' => 'fresh-blue',
                'template' => 'default',
            ];
        }
        return $this->normalizeDocument($decoded, $defaultText);
    }

    /**
     * @param array<string, mixed> $doc
     * @return array<string, mixed>
     */
    private function normalizeDocument(array $doc, string $defaultText): array
    {
        $doc['root'] = $this->normalizeNode(is_array($doc['root'] ?? null) ? $doc['root'] : [], $defaultText);
        $doc['theme'] = is_string($doc['theme'] ?? null) && $doc['theme'] !== '' ? $doc['theme'] : 'fresh-blue';
        $doc['template'] = is_string($doc['template'] ?? null) && $doc['template'] !== '' ? $doc['template'] : 'default';
        return $doc;
    }

    /**
     * @param array<string, mixed> $node
     * @return array<string, mixed>
     */
    private function normalizeNode(array $node, string $fallbackText = ''): array
    {
        $data = is_array($node['data'] ?? null) ? $node['data'] : [];
        if (empty($data['id']) || !is_string($data['id'])) {
            $data['id'] = $this->generateNodeId();
        }
        if (empty($data['created'])) {
            $data['created'] = (int) round(microtime(true) * 1000);
        }
        if (!isset($data['text']) || !is_string($data['text'])) {
            $data['text'] = $fallbackText;
        }
        $children = [];
        foreach (is_array($node['children'] ?? null) ? $node['children'] : [] as $child) {
            if (is_array($child)) {
                $children[] = $this->normalizeNode($child);
            }
        }
        return [
            'data' => $data,
            'children' => $children,
        ];
    }

    /**
     * @param array<string, mixed> $spec
     * @return array<string, mixed>
     */
    private function buildNodeFromSpec(array $spec): array
    {
        $node = $this->makeNode((string) ($spec['text'] ?? ''));
        if (!empty($spec['note'])) {
            $node['data']['note'] = (string) $spec['note'];
        }
        if (isset($spec['priority'])) {
            $p = intval($spec['priority']);
            if ($p >= 1 && $p <= 9) {
                $node['data']['priority'] = $p;
            }
        }
        if (isset($spec['progress'])) {
            $p = intval($spec['progress']);
            if ($p >= 1 && $p <= 9) {
                $node['data']['progress'] = $p;
            }
        }
        if (!empty($spec['resource']) && is_array($spec['resource'])) {
            $node['data']['resource'] = array_values(array_filter(array_map('strval', $spec['resource']), fn (string $v) => trim($v) !== ''));
        }
        if (!empty($spec['children']) && is_array($spec['children'])) {
            foreach ($spec['children'] as $childSpec) {
                if (is_string($childSpec) && trim($childSpec) !== '') {
                    $node['children'][] = $this->makeNode(trim($childSpec));
                } elseif (is_array($childSpec) && trim((string) ($childSpec['text'] ?? '')) !== '') {
                    $node['children'][] = $this->buildNodeFromSpec($childSpec);
                }
            }
        }
        return $node;
    }

    /**
     * @return array<string, mixed>
     */
    private function makeNode(string $text): array
    {
        return [
            'data' => [
                'id' => $this->generateNodeId(),
                'created' => (int) round(microtime(true) * 1000),
                'text' => $text,
            ],
            'children' => [],
        ];
    }

    private function generateNodeId(): string
    {
        return substr(bin2hex(random_bytes(8)), 0, 12);
    }

    /**
     * 将 Markdown 缩进列表或标题大纲解析为导图树
     *
     * @return array<string, mixed>
     */
    private function parseOutlineToTree(string $outline, string $fallbackRoot): array
    {
        $lines = DocumentConverter::splitLines($outline);
        $items = [];

        foreach ($lines as $rawLine) {
            if (trim($rawLine) === '') {
                continue;
            }
            // 支持 "# 标题" 语法
            if (preg_match('/^(#{1,6})\s+(.+)$/', trim($rawLine), $m)) {
                $items[] = [
                    'level' => strlen($m[1]) - 1,
                    'text' => $this->stripInlineMeta(trim($m[2])),
                ];
                continue;
            }
            // 支持缩进无序列表 "- 节点" / "* 节点"
            if (preg_match('/^([ \t]*)[-*+]\s+(.+)$/', $rawLine, $m)) {
                $indentStr = str_replace("\t", '  ', $m[1]);
                $items[] = [
                    'level' => (int) floor(strlen($indentStr) / 2),
                    'text' => $this->stripInlineMeta(trim($m[2])),
                ];
                continue;
            }
            // 普通单行文本视作顶级节点
            $items[] = [
                'level' => 0,
                'text' => $this->stripInlineMeta(trim($rawLine)),
            ];
        }

        if (empty($items)) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '导图大纲内容不能为空');
        }

        // 若存在多个 level=0 节点，自动包一层文档标题根节点
        $zeroCount = count(array_filter($items, fn (array $item) => $item['level'] === 0));
        if ($zeroCount > 1) {
            array_unshift($items, ['level' => -1, 'text' => $fallbackRoot]);
        }

        $rootItem = array_shift($items);
        $root = $this->makeNode($rootItem['text'] !== '' ? $rootItem['text'] : $fallbackRoot);

        // 用索引栈维护父子路径，避免引用悬空
        $pathStack = [['level' => $rootItem['level'], 'path' => []]];
        foreach ($items as $item) {
            $level = $item['level'];
            while (count($pathStack) > 1 && $pathStack[count($pathStack) - 1]['level'] >= $level) {
                array_pop($pathStack);
            }
            $parentPath = $pathStack[count($pathStack) - 1]['path'];
            $newNode = $this->makeNode($item['text']);
            $childIndex = $this->appendChildAtPath($root, $parentPath, $newNode);
            $pathStack[] = ['level' => $level, 'path' => array_merge($parentPath, [$childIndex])];
        }

        return $root;
    }

    /**
     * @param array<string, mixed> $root
     * @param int[] $path
     * @param array<string, mixed> $child
     */
    private function appendChildAtPath(array &$root, array $path, array $child): int
    {
        $cursor = &$root;
        foreach ($path as $idx) {
            $cursor = &$cursor['children'][$idx];
        }
        $cursor['children'][] = $child;
        return count($cursor['children']) - 1;
    }

    private function stripInlineMeta(string $text): string
    {
        // 若 AI 复制了 outline 输出里的 [#node_id] 尾标，自动去除避免写进节点文字
        $cleaned = preg_replace('/\s*\[#[a-zA-Z0-9_-]+\]\s*$/', '', $text) ?? $text;
        return trim($cleaned);
    }

    /**
     * @param array<string, mixed> $node
     * @param string[] $lines
     */
    private function renderOutline(array $node, int $level, int $maxDepth, array &$lines): void
    {
        $data = is_array($node['data'] ?? null) ? $node['data'] : [];
        $text = str_replace(["\r", "\n"], ' ', trim((string) ($data['text'] ?? '')));
        $id = (string) ($data['id'] ?? '');
        $suffix = $id !== '' ? " [#{$id}]" : '';
        if (!empty($data['priority'])) {
            $suffix .= " (P{$data['priority']})";
        }
        if (!empty($data['note'])) {
            $notePreview = mb_substr(str_replace(["\r", "\n"], ' ', (string) $data['note']), 0, 60);
            $suffix .= " {note: {$notePreview}}";
        }

        $children = is_array($node['children'] ?? null) ? $node['children'] : [];
        if ($level >= $maxDepth && !empty($children)) {
            $suffix .= ' (+' . count($children) . ' children)';
        }

        $lines[] = str_repeat('  ', $level) . '- ' . $text . $suffix;

        if ($level >= $maxDepth) {
            return;
        }
        foreach ($children as $child) {
            if (is_array($child)) {
                $this->renderOutline($child, $level + 1, $maxDepth, $lines);
            }
        }
    }

    /**
     * @param array<string, mixed> $root
     */
    private function renderFullOutline(array $root): string
    {
        $lines = [];
        $this->renderOutline($root, 0, 20, $lines);
        return implode("\n", $lines);
    }

    /**
     * @param array<string, mixed> $node
     * @return array{total_nodes: int, max_depth: int}
     */
    private function collectStats(array $node, int $depth = 1): array
    {
        $total = 1;
        $maxDepth = $depth;
        foreach (is_array($node['children'] ?? null) ? $node['children'] : [] as $child) {
            if (is_array($child)) {
                $sub = $this->collectStats($child, $depth + 1);
                $total += $sub['total_nodes'];
                $maxDepth = max($maxDepth, $sub['max_depth']);
            }
        }
        return ['total_nodes' => $total, 'max_depth' => $maxDepth];
    }

    /**
     * @param array<string, mixed> $node
     * @return array<string, mixed>|null
     */
    private function findNodeById(array $node, string $targetId): ?array
    {
        if ((string) ($node['data']['id'] ?? '') === $targetId) {
            return $node;
        }
        foreach (is_array($node['children'] ?? null) ? $node['children'] : [] as $child) {
            if (is_array($child)) {
                $found = $this->findNodeById($child, $targetId);
                if ($found !== null) {
                    return $found;
                }
            }
        }
        return null;
    }

    /**
     * @param array<string, mixed> $node
     * @param callable(array<string, mixed>&): void $mutator
     */
    private function mutateNodeById(array &$node, string $targetId, callable $mutator): bool
    {
        if ((string) ($node['data']['id'] ?? '') === $targetId) {
            $mutator($node);
            return true;
        }
        if (!isset($node['children']) || !is_array($node['children'])) {
            return false;
        }
        foreach ($node['children'] as &$child) {
            if (is_array($child) && $this->mutateNodeById($child, $targetId, $mutator)) {
                return true;
            }
        }
        unset($child);
        return false;
    }

    /**
     * @param array<string, mixed> $node
     * @return array<string, mixed>|null
     */
    private function removeNodeById(array &$node, string $targetId): ?array
    {
        if (!isset($node['children']) || !is_array($node['children'])) {
            return null;
        }
        foreach ($node['children'] as $idx => $child) {
            if (!is_array($child)) {
                continue;
            }
            if ((string) ($child['data']['id'] ?? '') === $targetId) {
                array_splice($node['children'], $idx, 1);
                return $child;
            }
            $removed = $this->removeNodeById($node['children'][$idx], $targetId);
            if ($removed !== null) {
                return $removed;
            }
        }
        return null;
    }

    /**
     * @param array<string, mixed> $doc
     */
    private function encodeDocument(array $doc): string
    {
        $json = json_encode($doc, JSON_UNESCAPED_UNICODE);
        if ($json === false) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '思维导图 JSON 序列化失败');
        }
        if (strlen($json) > self::MAX_CONTENT_BYTES) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '思维导图内容超过 2MB 大小限制');
        }
        return $json;
    }
}
