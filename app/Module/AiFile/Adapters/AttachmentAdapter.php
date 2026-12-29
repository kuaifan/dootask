<?php

namespace App\Module\AiFile\Adapters;

use App\Exceptions\ApiException;
use App\Models\File;
use App\Models\FileContent;
use App\Models\ProjectTask;
use App\Models\ProjectTaskFile;
use App\Models\User;
use App\Models\WebSocketDialogMsgAttachment;
use App\Module\AiFile\AiFileException;
use App\Module\Manticore\ManticoreFile;
use App\Services\CollaborationFileService;

/**
 * 附件授权读取（task_file / message_file）与 uploads 路径归属鉴权（加固 file/fetch）
 */
class AttachmentAdapter
{
    private const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'];

    /**
     * 按实体类型鉴权读取任务附件或消息文件文本内容
     *
     * @return array<string, mixed>
     */
    public static function readAttachment(User $user, string $entityType, int $entityId, int $offset = 0, int $limit = 50000): array
    {
        if ($entityId <= 0) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'entity_id 参数错误');
        }

        if ($entityType === 'task_file') {
            $taskFile = ProjectTaskFile::find($entityId);
            if (!$taskFile) {
                throw new ApiException('文件不存在或已被删除');
            }
            // 校验用户是否有权查看对应任务
            ProjectTask::userTask(intval($taskFile->task_id));

            $rawPath = (string) $taskFile->getRawOriginal('path');
            $ext = strtolower((string) $taskFile->ext);
            return self::extractOrDescribe($entityType, $entityId, (string) $taskFile->name, $ext, intval($taskFile->size), $rawPath, $offset, $limit);
        }

        if ($entityType === 'message_file') {
            $attachment = WebSocketDialogMsgAttachment::whereId($entityId)->first()
                ?? WebSocketDialogMsgAttachment::whereMsgId($entityId)->first();
            if (!$attachment) {
                throw new ApiException('文件不存在或已被删除');
            }
            CollaborationFileService::authorizeAttachment($attachment, $user);

            $rawPath = (string) $attachment->path;
            $ext = strtolower((string) ($attachment->ext ?: pathinfo($rawPath, PATHINFO_EXTENSION)));
            return self::extractOrDescribe($entityType, intval($attachment->id), (string) $attachment->name, $ext, intval($attachment->size), $rawPath, $offset, $limit);
        }

        throw new AiFileException(AiFileException::FORMAT_INVALID, "不支持的附件类型：{$entityType}");
    }

    /**
     * 校验用户是否有权通过路径读取 uploads 下的文件（用于加固 api/file/fetch，消除横向越权）
     * 返回规范化后的相对路径（uploads/...）
     */
    public static function authorizeFetchPath(User $user, string $pathOrUrl): string
    {
        $relative = self::normalizeUploadsPath($pathOrUrl);
        if ($relative === null) {
            throw new AiFileException(AiFileException::PERMISSION_DENIED, '不支持的文件路径');
        }

        // 1. 优先反查文件中心 FileContent（url 存于 JSON content 中）
        $candidates = FileContent::where('content', 'like', '%' . self::escapeLike($relative) . '%')
            ->orderByDesc('id')
            ->limit(20)
            ->get();
        foreach ($candidates as $content) {
            $decoded = json_decode((string) $content->getRawOriginal('content'), true);
            $url = is_array($decoded) ? ltrim(str_replace('\\', '/', (string) ($decoded['url'] ?? '')), '/') : '';
            if ($url === $relative && intval($content->fid) > 0) {
                File::permissionFind(intval($content->fid), $user, 0);
                return $relative;
            }
        }

        // 2. 反查消息附件表 WebSocketDialogMsgAttachment
        $msgAttachment = WebSocketDialogMsgAttachment::whereIn('path', [$relative, '/' . $relative])
            ->orWhere('path', 'like', '%/' . self::escapeLike($relative))
            ->orderByDesc('id')
            ->first();
        if ($msgAttachment) {
            $resolved = self::normalizeUploadsPath((string) $msgAttachment->path);
            if ($resolved === $relative) {
                CollaborationFileService::authorizeAttachment($msgAttachment, $user);
                return $relative;
            }
        }

        // 3. 反查任务附件表 ProjectTaskFile
        $taskFile = ProjectTaskFile::whereIn('path', [$relative, '/' . $relative])
            ->orderByDesc('id')
            ->first();
        if ($taskFile) {
            ProjectTask::userTask(intval($taskFile->task_id));
            return $relative;
        }

        // 4. 若是富文本正文内嵌图片或未登记归属的内部路径：按 uploads/file/document/{Ym}/{fileId}/... 反查 fileId 校验
        if (preg_match('#^uploads/file/[^/]+/\d{6}/(\d+)/#', $relative, $m)) {
            File::permissionFind(intval($m[1]), $user, 0);
            return $relative;
        }

        throw new AiFileException(AiFileException::PERMISSION_DENIED, '无权访问该文件或文件归属无法验证');
    }

    /**
     * 规范化路径并防止目录穿越，校验真实文件位于 public/uploads 目录下
     */
    public static function normalizeUploadsPath(string $pathOrUrl): ?string
    {
        $trimmed = trim($pathOrUrl);
        if ($trimmed === '' || str_contains($trimmed, "\0")) {
            return null;
        }
        if (str_starts_with($trimmed, 'http://') || str_starts_with($trimmed, 'https://')) {
            $parsed = parse_url($trimmed, PHP_URL_PATH);
            $trimmed = is_string($parsed) ? $parsed : '';
        }
        $decoded = rawurldecode($trimmed);
        if ($decoded === '' || str_contains($decoded, "\0")) {
            return null;
        }
        $decoded = str_replace('\\', '/', $decoded);
        if (preg_match('/^.*?(uploads\/.*)$/', $decoded, $matches)) {
            $relative = $matches[1];
        } else {
            return null;
        }

        // 拒绝路径穿越段
        foreach (explode('/', $relative) as $seg) {
            if ($seg === '..' || $seg === '.') {
                return null;
            }
        }

        $uploadsRoot = realpath(public_path('uploads'));
        $fullPath = realpath(public_path($relative));
        if ($uploadsRoot === false || $fullPath === false || !is_file($fullPath)) {
            return null;
        }
        $prefix = rtrim($uploadsRoot, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
        return str_starts_with($fullPath, $prefix) ? $relative : null;
    }

    /**
     * @return array<string, mixed>
     */
    private static function extractOrDescribe(
        string $entityType,
        int $entityId,
        string $name,
        string $ext,
        int $size,
        string $rawPath,
        int $offset,
        int $limit
    ): array {
        $isImage = in_array($ext, self::IMAGE_EXTS, true);
        $meta = [
            'entity_type' => $entityType,
            'entity_id' => $entityId,
            'name' => $name,
            'ext' => $ext,
            'size' => $size,
            'is_image' => $isImage,
        ];

        if ($isImage) {
            return [
                'meta' => $meta,
                'view' => 'image',
                'content' => '',
                'warnings' => ['图片附件不支持文本提取，请直接通过多模态视觉读取。'],
            ];
        }

        $resolved = self::normalizeUploadsPath($rawPath);
        if ($resolved === null) {
            throw new ApiException('附件源文件不存在或不可读取');
        }

        $extracted = ManticoreFile::extractFileContentPaginated($resolved, $offset, $limit);
        if (isset($extracted['error'])) {
            throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, (string) $extracted['error']);
        }

        return [
            'meta' => $meta,
            'view' => 'text',
            'range' => [
                'offset' => $extracted['offset'],
                'limit' => $extracted['limit'],
                'total_chars' => $extracted['total_length'],
                'has_more' => $extracted['has_more'],
            ],
            'content' => $extracted['content'],
            'warnings' => [],
        ];
    }

    private static function escapeLike(string $value): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $value);
    }
}
