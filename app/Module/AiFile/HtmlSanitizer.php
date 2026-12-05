<?php

namespace App\Module\AiFile;

use DOMDocument;
use DOMElement;
use DOMNode;

/**
 * 富文本 HTML 安全净化与 TinyMCE 兼容规整（对齐 resources/web/src/editor/schema.ts 与 rich/extensions.ts）
 * - 过滤 script/iframe/事件属性/危险协议
 * - <u> → <span style="text-decoration: underline;">
 * - <a> 统一加 target="_blank"，移除 rel/class
 * - <table> 缺样式时补 border="1" style="border-collapse: collapse; width: 100%;"
 * - 任务列表 input[type=checkbox] 规整为 <ul class="tox-checklist"><li class="tox-checklist--checked">
 * - <pre><code class="language-xxx"> 规整为 <pre class="language-xxx"><code>
 */
class HtmlSanitizer
{
    private const ALLOWED_TAGS = [
        'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'strong', 'b', 'em', 'i', 's', 'del', 'sub', 'sup',
        'code', 'pre', 'blockquote', 'ul', 'ol', 'li',
        'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col',
        'span', 'div', 'video', 'source',
    ];

    private const DROP_WITH_CONTENT_TAGS = [
        'script', 'style', 'iframe', 'object', 'embed', 'applet', 'form', 'svg', 'math', 'noscript', 'template',
    ];

    /** @var array<string, string[]> */
    private const ALLOWED_ATTRS = [
        '*' => ['style'],
        'a' => ['href', 'target', 'title'],
        'img' => ['src', 'alt', 'title', 'width', 'height', 'original-width', 'original-height'],
        'table' => ['border', 'cellpadding', 'cellspacing', 'width'],
        'td' => ['colspan', 'rowspan', 'width'],
        'th' => ['colspan', 'rowspan', 'width'],
        'col' => ['span', 'width'],
        'pre' => ['class'],
        'code' => ['class'],
        'ul' => ['class'],
        'li' => ['class', 'data-checked'],
        'video' => ['src', 'controls', 'width', 'height', 'poster', 'preload'],
        'source' => ['src', 'type'],
    ];

    private const ALLOWED_STYLE_PROPS = [
        'color',
        'background-color',
        'text-decoration',
        'text-align',
        'padding-left',
        'text-indent',
        'width',
        'height',
        'min-width',
        'border',
        'border-collapse',
    ];

    public static function sanitize(string $html): string
    {
        $trimmed = trim($html);
        if ($trimmed === '') {
            return '';
        }

        $previous = libxml_use_internal_errors(true);
        $dom = new DOMDocument('1.0', 'UTF-8');
        $wrapped = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body><div id="__ai_file_root__">' . $trimmed . '</div></body></html>';
        $dom->loadHTML($wrapped, LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD | LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        $root = $dom->getElementById('__ai_file_root__');
        if (!$root) {
            return '';
        }

        self::cleanNode($dom, $root);

        $out = '';
        foreach ($root->childNodes as $child) {
            $out .= $dom->saveHTML($child);
        }
        return trim($out);
    }

    private static function cleanNode(DOMDocument $dom, DOMNode $parent): void
    {
        $children = [];
        foreach ($parent->childNodes as $child) {
            $children[] = $child;
        }

        foreach ($children as $node) {
            if ($node->nodeType === XML_COMMENT_NODE) {
                $parent->removeChild($node);
                continue;
            }
            if (!($node instanceof DOMElement)) {
                continue;
            }

            $tag = strtolower($node->tagName);

            // 彻底移除危险标签及其内容
            if (in_array($tag, self::DROP_WITH_CONTENT_TAGS, true)) {
                $parent->removeChild($node);
                continue;
            }

            // <u> → <span style="text-decoration: underline;">
            if ($tag === 'u') {
                $span = $dom->createElement('span');
                $span->setAttribute('style', 'text-decoration: underline;');
                while ($node->firstChild) {
                    $span->appendChild($node->firstChild);
                }
                $parent->replaceChild($span, $node);
                self::cleanNode($dom, $span);
                continue;
            }

            // 任务清单 checkbox 规整（CommonMark GFM 生成的 <input type="checkbox">）
            if ($tag === 'input') {
                $type = strtolower($node->getAttribute('type'));
                if ($type === 'checkbox' && $parent instanceof DOMElement && strtolower($parent->tagName) === 'li') {
                    $checked = $node->hasAttribute('checked');
                    if ($checked) {
                        $parent->setAttribute('class', 'tox-checklist--checked');
                    }
                    if ($parent->parentNode instanceof DOMElement && strtolower($parent->parentNode->tagName) === 'ul') {
                        $parent->parentNode->setAttribute('class', 'tox-checklist');
                    }
                }
                $parent->removeChild($node);
                continue;
            }

            // 非白名单标签：拆壳保留子内容
            if (!in_array($tag, self::ALLOWED_TAGS, true)) {
                self::cleanNode($dom, $node);
                while ($node->firstChild) {
                    $parent->insertBefore($node->firstChild, $node);
                }
                $parent->removeChild($node);
                continue;
            }

            // 先递归清洗子节点（让 checkbox 等先把父级 class 设好）
            self::cleanNode($dom, $node);

            // 清洗属性并按 TinyMCE 规范规整
            self::sanitizeAttributes($node, $tag);
            self::normalizeTinyMceNode($node, $tag);
        }
    }

    private static function sanitizeAttributes(DOMElement $node, string $tag): void
    {
        $allowed = array_merge(self::ALLOWED_ATTRS['*'], self::ALLOWED_ATTRS[$tag] ?? []);
        $toRemove = [];

        foreach ($node->attributes as $attr) {
            $name = strtolower($attr->name);
            if (str_starts_with($name, 'on') || !in_array($name, $allowed, true)) {
                $toRemove[] = $attr->name;
            }
        }
        foreach ($toRemove as $attrName) {
            $node->removeAttribute($attrName);
        }

        if ($node->hasAttribute('style')) {
            $cleanStyle = self::sanitizeStyle($node->getAttribute('style'));
            if ($cleanStyle === '') {
                $node->removeAttribute('style');
            } else {
                $node->setAttribute('style', $cleanStyle);
            }
        }

        foreach (['href', 'src', 'poster'] as $urlAttr) {
            if ($node->hasAttribute($urlAttr)) {
                $url = trim($node->getAttribute($urlAttr));
                if (!self::isSafeUrl($url, $urlAttr === 'src' && $tag === 'img')) {
                    $node->removeAttribute($urlAttr);
                }
            }
        }

        if ($node->hasAttribute('class')) {
            $cleanClass = self::sanitizeClass($tag, $node->getAttribute('class'));
            if ($cleanClass === '') {
                $node->removeAttribute('class');
            } else {
                $node->setAttribute('class', $cleanClass);
            }
        }
    }

    private static function normalizeTinyMceNode(DOMElement $node, string $tag): void
    {
        if ($tag === 'a') {
            if ($node->hasAttribute('href')) {
                $node->setAttribute('target', '_blank');
            }
            $node->removeAttribute('rel');
            $node->removeAttribute('class');
            return;
        }

        if ($tag === 'table') {
            if (!$node->hasAttribute('border')) {
                $node->setAttribute('border', '1');
            }
            if (!$node->hasAttribute('style')) {
                $node->setAttribute('style', 'border-collapse: collapse; width: 100%;');
            }
            return;
        }

        if ($tag === 'pre') {
            // <pre><code class="language-xxx"> → <pre class="language-xxx"><code>
            foreach ($node->childNodes as $child) {
                if ($child instanceof DOMElement && strtolower($child->tagName) === 'code') {
                    $codeClass = $child->getAttribute('class');
                    if (preg_match('/\b(language-[a-z0-9_+-]+)\b/i', $codeClass, $m)) {
                        if (!$node->hasAttribute('class')) {
                            $node->setAttribute('class', strtolower($m[1]));
                        }
                        $child->removeAttribute('class');
                    }
                    break;
                }
            }
            return;
        }

        if ($tag === 'li' && $node->hasAttribute('data-checked')) {
            $checked = in_array(strtolower($node->getAttribute('data-checked')), ['true', ''], true);
            $node->removeAttribute('data-checked');
            if ($checked) {
                $node->setAttribute('class', 'tox-checklist--checked');
            }
            if ($node->parentNode instanceof DOMElement && strtolower($node->parentNode->tagName) === 'ul') {
                $node->parentNode->setAttribute('class', 'tox-checklist');
            }
        }
    }

    private static function sanitizeStyle(string $style): string
    {
        $safe = [];
        foreach (explode(';', $style) as $decl) {
            $parts = explode(':', $decl, 2);
            if (count($parts) !== 2) {
                continue;
            }
            $prop = strtolower(trim($parts[0]));
            $val = trim($parts[1]);
            if ($prop === '' || $val === '' || !in_array($prop, self::ALLOWED_STYLE_PROPS, true)) {
                continue;
            }
            if (preg_match('/url\s*\(|expression\s*\(|@import|javascript:|behavior\s*:/i', $val)) {
                continue;
            }
            $safe[] = "{$prop}: {$val};";
        }
        return implode(' ', $safe);
    }

    private static function sanitizeClass(string $tag, string $classAttr): string
    {
        $tokens = preg_split('/\s+/', trim($classAttr)) ?: [];
        $kept = [];
        foreach ($tokens as $token) {
            if ($tag === 'ul' && $token === 'tox-checklist') {
                $kept[] = $token;
            } elseif ($tag === 'li' && $token === 'tox-checklist--checked') {
                $kept[] = $token;
            } elseif (($tag === 'pre' || $tag === 'code') && preg_match('/^language-[a-z0-9_+-]+$/i', $token)) {
                $kept[] = strtolower($token);
            }
        }
        return implode(' ', array_unique($kept));
    }

    private static function isSafeUrl(string $url, bool $allowDataImage): bool
    {
        if ($url === '') {
            return false;
        }
        $normalized = preg_replace('/[\x00-\x20]+/', '', strtolower($url)) ?? '';
        if (str_starts_with($normalized, 'javascript:') || str_starts_with($normalized, 'vbscript:')) {
            return false;
        }
        if (str_starts_with($normalized, 'data:')) {
            return $allowDataImage && (bool) preg_match('/^data:image\/(png|jpe?g|gif|webp);base64,/i', $normalized);
        }
        if (str_starts_with($normalized, 'http://') || str_starts_with($normalized, 'https://') || str_starts_with($normalized, 'mailto:')) {
            return true;
        }
        // 相对路径或锚点（不含其它未知协议）
        return !preg_match('/^[a-z][a-z0-9+.-]*:/i', $normalized);
    }
}
