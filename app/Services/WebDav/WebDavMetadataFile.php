<?php

namespace App\Services\WebDav;

/**
 * macOS Finder 在 WebDAV 上为每个条目探测/写入的元数据文件（AppleDouble `._*`、`.DS_Store`）。
 * 这类文件不落库：读取一律 404，写入静默丢弃，目录列表中隐藏。
 */
class WebDavMetadataFile
{
    public static function matches(string $name): bool
    {
        return str_starts_with($name, '._') || $name === '.DS_Store';
    }

    public static function matchesPath(string $path): bool
    {
        return self::matches(basename(rtrim($path, '/')));
    }
}
