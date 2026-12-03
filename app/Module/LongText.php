<?php

namespace App\Module;

use App\Models\WebSocketDialogMsg;

/**
 * 长文本消息：正文存成文件，消息里只留摘要
 */
class LongText
{
    public const THRESHOLD = 5000;

    public static function exceeds(string $text): bool
    {
        // 图片标签不计入长度
        return mb_strlen(preg_replace("/<img[^>]*?>/i", "", $text)) > self::THRESHOLD;
    }

    /**
     * @param int $dialogId
     * @param string $text 完整正文
     * @param bool $markdown
     * @return array|null 消息内容（desc 同时作为搜索关键词）；写文件失败时为 null
     */
    public static function store(int $dialogId, string $text, bool $markdown): ?array
    {
        $type = $markdown ? 'md' : 'htm';
        $path = "uploads/chat/" . date("Ym") . "/" . $dialogId . "/";
        Base::makeDir(public_path($path));
        $path .= md5($text) . ".htm";
        $file = public_path($path);
        if (!file_put_contents($file, $text)) {
            return null;
        }
        $size = filesize($file);
        if (!$size) {
            return null;
        }
        $plain = $text;
        if ($markdown) {
            $plain = Base::markdown2html(preg_replace("/:::\s*reasoning[\s\S]*?:::/", "", $plain));
        }
        return [
            'type' => $type,
            'desc' => mb_substr(WebSocketDialogMsg::filterEscape(strip_tags($plain)), 0, 200),
            'text' => MsgTool::truncateText($text, 500, $type),
            'file' => [
                'name' => "LongText-" . mb_strlen($text) . "." . $type,
                'size' => $size,
                'file' => $file,
                'path' => $path,
                'url' => Base::fillUrl($path),
                'thumb' => '',
                'width' => -1,
                'height' => -1,
                'ext' => $type,
            ],
        ];
    }

    /**
     * 长文本消息的完整正文；文件丢失时退回摘要
     *
     * @param array $data 消息内容（store 的返回）
     */
    public static function read(array $data): string
    {
        $path = (string)($data['file']['path'] ?? '');
        if (str_starts_with($path, 'uploads/') && !str_contains($path, '..') && is_file(public_path($path))) {
            return (string)file_get_contents(public_path($path));
        }
        return (string)($data['text'] ?? '');
    }
}
