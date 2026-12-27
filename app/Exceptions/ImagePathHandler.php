<?php

namespace App\Exceptions;

use App\Module\Base;
use App\Module\Image;

/**
 * 图片路径处理（原 Exceptions\Handler::ImagePathHandler，新结构下由 bootstrap/app.php
 * 的 withExceptions 在 NotFoundHttpException 时调用）
 */
class ImagePathHandler
{
    private const MAX_RULES = 10;

    private const MAX_DIMENSION = 8192;

    private const MAX_PIXELS = 67108864; // 8192 * 8192

    private const ALLOWED_SOURCE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'];

    /**
     * 严格解析并校验裁剪规则，任一规则非法即返回 null。
     *
     * @param string $rawRules
     * @return array<int, array{type: string, value: float|array{0: int, 1: int}, token: string}>|null
     */
    public static function parseRules(string $rawRules): ?array
    {
        $normalized = str_replace(['=', '&'], [':', ','], trim($rawRules));
        if ($normalized === '' || !preg_match('/^[a-z0-9.:,x]+$/', $normalized)) {
            return null;
        }

        $items = explode(',', $normalized);
        if (count($items) > self::MAX_RULES) {
            return null;
        }

        $parsed = [];
        foreach ($items as $item) {
            if ($item === '' || substr_count($item, ':') !== 1) {
                return null;
            }
            [$type, $value] = explode(':', $item, 2);

            if ($type === 'ratio') {
                if (!preg_match('/^\d+(?:\.\d+)?$/', $value)) {
                    return null;
                }
                $ratio = (float) $value;
                if ($ratio <= 0 || $ratio > 100) {
                    return null;
                }
                $parsed[] = [
                    'type' => 'ratio',
                    'value' => $ratio,
                    'token' => 'ratio-' . $value,
                ];
                continue;
            }

            if (in_array($type, ['size', 'percentage', 'cover', 'contain'], true)) {
                if (!preg_match('/^(\d+)x(\d+)$/', $value, $m)) {
                    return null;
                }
                $width = (int) $m[1];
                $height = (int) $m[2];
                if (($width === 0 && $height === 0) || $width > self::MAX_DIMENSION || $height > self::MAX_DIMENSION) {
                    return null;
                }
                if ($width > 0 && $height > 0 && $width * $height > self::MAX_PIXELS) {
                    return null;
                }
                $parsed[] = [
                    'type' => $type,
                    'value' => [$width, $height],
                    'token' => "{$type}-{$width}x{$height}",
                ];
                continue;
            }

            return null;
        }

        return $parsed ?: null;
    }

    /**
     * 校验目标相对路径并解析为限定根目录内的真实文件路径，防止路径穿越。
     */
    private static function resolveFileWithin(string $relativePath, string $allowedRoot): ?string
    {
        if ($relativePath === '' || str_contains($relativePath, "\0") || str_contains($relativePath, '..')) {
            return null;
        }
        $rootReal = realpath($allowedRoot);
        $fileReal = realpath(public_path($relativePath));
        if ($rootReal === false || $fileReal === false || !is_file($fileReal)) {
            return null;
        }
        if (!str_starts_with($fileReal, $rootReal . DIRECTORY_SEPARATOR)) {
            return null;
        }
        return $fileReal;
    }

    /**
     * 为缓存目录名做安全字符归一化，确保生成的路径仅含安全字符。
     */
    private static function sanitizeCacheDirName(string $file): string
    {
        $dirName = str_replace(['/', '.'], '_', $file);
        if (!preg_match('/^[A-Za-z0-9_-]+$/', $dirName)) {
            $sanitized = preg_replace('/[^A-Za-z0-9_-]/', '_', $dirName) ?? '';
            $dirName = trim($sanitized, '_') . '_' . substr(md5($file), 0, 8);
        }
        if (strlen($dirName) > 200) {
            $dirName = substr($dirName, 0, 160) . '_' . md5($file);
        }
        return $dirName;
    }

    /**
     * @param \Illuminate\Http\Request $request
     * @return \Symfony\Component\HttpFoundation\BinaryFileResponse|null 命中返回图片响应，未命中返回 null（继续默认 404）
     */
    public static function render($request)
    {
        $path = $request->path();

        // 处理图片
        $patternCrop = '/^(uploads\/.*\.(png|jpg|jpeg))\/crop\/([^\/]+)$/';
        $patternThumb = '/^(uploads\/.*)_thumb\.(png|jpg|jpeg)$/';
        $matchesCrop = null;
        $matchesThumb = null;
        if (preg_match($patternCrop, $path, $matchesCrop) || preg_match($patternThumb, $path, $matchesThumb)) {
            // 获取并严格校验参数
            if ($matchesCrop) {
                $file = $matchesCrop[1];
                $ext = strtolower($matchesCrop[2]);
                $parsedRules = self::parseRules($matchesCrop[3]);
            } elseif ($matchesThumb) {
                $file = $matchesThumb[1];
                $ext = strtolower($matchesThumb[2]);
                $parsedRules = self::parseRules('percentage:320x0');
            } else {
                return null;
            }
            if ($parsedRules === null) {
                return null;
            }

            // 校验源文件位于 public/uploads 内且为允许的图片格式
            $sourcePath = self::resolveFileWithin($file, public_path('uploads'));
            if ($sourcePath === null) {
                return null;
            }
            $sourceExt = strtolower(pathinfo($sourcePath, PATHINFO_EXTENSION));
            if (!in_array($sourceExt, self::ALLOWED_SOURCE_EXTS, true)) {
                return null;
            }

            // 提取年月
            $Ym = date("Ym");
            if (preg_match('/\/(\d{6})\//', $file, $ms)) {
                $Ym = $ms[1];
            }

            // 仅使用规范化后的规则 token 拼接缓存文件名，绝不带入原始用户输入
            $dirName = self::sanitizeCacheDirName($file);
            $tokens = array_column($parsedRules, 'token');
            $fileName = implode('_', $tokens) . '.' . $ext;
            $savePath = public_path('uploads/tmp/crop/' . $Ym . '/' . $dirName . '/' . $fileName);
            if (file_exists($savePath)) {
                // 设置头部声明图片缓存
                return response()->file($savePath, [
                    'Pragma' => 'public',
                    'Cache-Control' => 'max-age=1814400',
                    'Expires' => gmdate('D, d M Y H:i:s', time() + 1814400) . ' GMT',
                    'Last-Modified' => gmdate('D, d M Y H:i:s', filemtime($savePath)) . ' GMT',
                    'ETag' => md5_file($savePath)
                ]);
            }

            // 判断删除多余文件
            $saveDir = dirname($savePath);
            if (is_dir($saveDir)) {
                $items = glob($saveDir . '/*');
                if (count($items) > 5) {
                    usort($items, function ($a, $b) {
                        return filemtime($b) - filemtime($a);
                    });
                    $itemsToDelete = array_slice($items, 5);
                    foreach ($itemsToDelete as $item) {
                        if (is_file($item)) {
                            unlink($item);
                        }
                    }
                }
            } else {
                Base::makeDir($saveDir);
            }

            // 处理图片
            try {
                $handle = 0;
                $image = new Image($sourcePath);
                foreach ($parsedRules as $rule) {
                    switch ($rule['type']) {
                        // 按比例裁剪
                        case 'ratio':
                            $image->ratioCrop((float) $rule['value']);
                            $handle++;
                            break;

                        // 按尺寸缩放
                        case 'size':
                            [$width, $height] = $rule['value'];
                            $image->resize($width, $height);
                            $handle++;
                            break;

                        // 按尺寸缩放
                        case 'percentage':
                        case 'cover':
                        case 'contain':
                            [$width, $height] = $rule['value'];
                            $image->thumb($width, $height, $rule['type']);
                            $handle++;
                            break;
                    }
                }
                if ($handle > 0) {
                    $image->saveTo($savePath);
                    Image::compressImage($savePath, 80);
                    return response()->file($savePath, [
                        'Pragma' => 'public',
                        'Cache-Control' => 'max-age=1814400',
                        'Expires' => gmdate('D, d M Y H:i:s', time() + 1814400) . ' GMT',
                        'Last-Modified' => gmdate('D, d M Y H:i:s', filemtime($savePath)) . ' GMT',
                        'ETag' => md5_file($savePath)
                    ]);
                } else {
                    $image->destroy();
                }
            } catch (\ImagickException) { }
        }

        // 容错处理
        $patternFault = '/^(images\/.*\.(png|jpg|jpeg))\/crop\/([^\/]+)$/';
        $matchesFault = null;
        if (preg_match($patternFault, $path, $matchesFault)) {
            $file = self::resolveFileWithin($matchesFault[1], public_path('images'));
            if ($file === null) {
                $file = public_path('images/other/imgerr.jpg');
            }
            if (file_exists($file)) {
                return response()->file($file);
            }
        }

        return null;
    }
}
