<?php

namespace App\Module\AiFile;

use App\Exceptions\ApiException;
use App\Models\File;
use App\Models\FileContent;
use App\Models\User;
use App\Module\AiFile\Adapters\AttachmentAdapter;
use App\Module\AiFile\Adapters\DocumentAdapter;
use App\Module\AiFile\Adapters\DrawioAdapter;
use App\Module\AiFile\Adapters\FileAdapterInterface;
use App\Module\AiFile\Adapters\MindAdapter;
use App\Module\AiFile\Adapters\OfficeAdapter;
use App\Module\AiFile\Adapters\TextAdapter;
use App\Module\Base;
use App\Module\Lock;
use App\Module\Manticore\ManticoreFile;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * AI 文件深度读写编排服务（无状态，适配 Swoole 常驻进程）
 * - 统一校验权限、乐观锁版本、落盘与历史版本写入、WebSocket source=ai 推送
 * - P0 完整支持读写/Patch：document（HTML 富文本 + Markdown）、code、txt，以及附件授权读取
 * - 其他文件类型（mind/drawio/office/pdf）提供基础大纲与只读降级，写操作明确返回 unsupported_type
 */
class FileAiService
{
    public const SOURCE_AI = 'ai';
    public const SOURCE_AI_ROLLBACK = 'ai_rollback';

    private const MAX_SUMMARY_LENGTH = 120;

    /**
     * 获取文件大纲与版本元信息
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public function outline(User $user, int $fileId, array $options = []): array
    {
        $permission = 0;
        $file = File::permissionFind($fileId, $user, 0, $permission);
        if ($file->type === 'folder') {
            throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, '文件夹不支持读取大纲');
        }

        $latest = $this->latestContent($file->id);
        $meta = $this->buildMeta($file, $permission, $latest);
        $adapter = $this->resolveAdapter($file);

        if ($this->isOffice($file)) {
            $office = new OfficeAdapter();
            $diskPath = OfficeAdapter::resolveDiskPath($file, $this->storedRelPath($latest));
            return [
                'meta' => $meta,
                'capabilities' => $office->capabilities($file, $permission),
                'outline' => $office->outline($file, $diskPath, $options),
            ];
        }

        if ($adapter) {
            $raw = $this->readRawContent($file, $latest);
            return [
                'meta' => $meta,
                'capabilities' => $adapter->capabilities($file, $permission),
                'outline' => $adapter->outline($file, $raw, $options),
            ];
        }

        // 其他上传文件（如 PDF/CSV/RTF）：返回只读降级能力与基础统计
        $canRead = in_array(strtolower((string) $file->ext), ['pdf', 'csv', 'rtf'], true);
        return [
            'meta' => $meta,
            'capabilities' => $canRead ? ['read'] : [],
            'outline' => [
                'format' => $file->type,
                'ext' => $file->ext,
                'size' => intval($file->size),
            ],
        ];
    }

    /**
     * 读取文件内容（支持分片、视图切换、指定历史版本）
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public function read(User $user, int $fileId, array $options = []): array
    {
        $permission = 0;
        $file = File::permissionFind($fileId, $user, 0, $permission);
        if ($file->type === 'folder') {
            throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, '文件夹不支持读取内容');
        }

        $historyId = intval($options['history_id'] ?? 0);
        $targetContent = $historyId > 0
            ? FileContent::whereFid($file->id)->whereId($historyId)->first()
            : $this->latestContent($file->id);
        if ($historyId > 0 && !$targetContent) {
            throw new ApiException('历史版本不存在或已被删除');
        }

        $meta = $this->buildMeta($file, $permission, $targetContent);

        if ($this->isOffice($file)) {
            $office = new OfficeAdapter();
            $diskPath = OfficeAdapter::resolveDiskPath($file, $this->storedRelPath($targetContent));
            $result = $office->read($file, $diskPath, $options);
            return array_merge(['meta' => $meta], $result);
        }

        $adapter = $this->resolveAdapter($file);

        if ($adapter) {
            $raw = $this->readRawContent($file, $targetContent);
            $result = $adapter->read($file, $raw, $options);
            return array_merge(['meta' => $meta], $result);
        }

        // 其他类型降级：复用 ManticoreFile 分页文本提取
        $offset = max(0, intval($options['offset'] ?? 0));
        $limit = max(1, min(50000, intval($options['limit'] ?? 50000)));
        $extracted = ManticoreFile::extractFileContentPaginated($file, $offset, $limit);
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

    /**
     * 结构化局部修改（带乐观锁、可选 dry_run 预演）
     *
     * @param array<int, array<string, mixed>> $operations
     * @return array<string, mixed>
     */
    public function patch(
        User $user,
        int $fileId,
        int $baseVersionId,
        array $operations,
        bool $dryRun = false,
        string $summary = '',
        string $conflictPolicy = 'reject'
    ): array {
        $file = File::permissionFind($fileId, $user, 1);
        $summary = $this->normalizeSummary($summary);

        if ($this->isOffice($file)) {
            return $this->patchOffice($user, $file, $baseVersionId, $operations, $dryRun, $summary, $conflictPolicy);
        }

        $adapter = $this->requireWritableAdapter($file);

        if ($dryRun) {
            $latest = $this->latestContent($file->id);
            $this->assertVersionMatch($latest, $baseVersionId);
            $raw = $this->readRawContent($file, $latest);
            $computed = $adapter->patch($file, $raw, $operations);
            return [
                'file_id' => $file->id,
                'dry_run' => true,
                'prev_version_id' => $latest?->id ?? 0,
                'version_id' => $latest?->id ?? 0,
                'size' => strlen($computed['raw_content']),
                'applied_ops' => $computed['applied_ops'],
                'summary' => $summary,
                'diff' => $computed['diff'],
                'warnings' => $computed['warnings'],
            ];
        }

        return $this->withFileWriteLock($file->id, function () use ($user, $file, $adapter, $baseVersionId, $operations, $summary): array {
            return DB::transaction(function () use ($user, $file, $adapter, $baseVersionId, $operations, $summary): array {
                $locked = File::whereId($file->id)->lockForUpdate()->first();
                if (!$locked) {
                    throw new ApiException('文件不存在或已被删除');
                }
                File::permissionFind($locked->id, $user, 1);

                $latest = $this->latestContent($locked->id);
                $this->assertVersionMatch($latest, $baseVersionId);
                $raw = $this->readRawContent($locked, $latest);
                $computed = $adapter->patch($locked, $raw, $operations);

                $saved = $this->persistContent(
                    $locked,
                    $user,
                    $computed['raw_content'],
                    $computed['plain_text'],
                    self::SOURCE_AI,
                    $summary,
                    $latest?->id ?? 0
                );

                return [
                    'file_id' => $locked->id,
                    'dry_run' => false,
                    'prev_version_id' => $latest?->id ?? 0,
                    'version_id' => $saved->id,
                    'size' => intval($saved->size),
                    'applied_ops' => $computed['applied_ops'],
                    'summary' => $summary,
                    'diff' => $computed['diff'],
                    'warnings' => $computed['warnings'],
                ];
            });
        });
    }

    /**
     * 整篇覆盖写入（带乐观锁、格式校验与可选 dry_run）
     *
     * @return array<string, mixed>
     */
    public function write(
        User $user,
        int $fileId,
        int $baseVersionId,
        string $inputFormat,
        string $newContent,
        bool $dryRun = false,
        string $summary = '',
        string $conflictPolicy = 'reject'
    ): array {
        $file = File::permissionFind($fileId, $user, 1);
        $summary = $this->normalizeSummary($summary);

        if ($this->isOffice($file)) {
            return $this->writeOffice($user, $file, $baseVersionId, $inputFormat, $newContent, $dryRun, $summary, $conflictPolicy);
        }

        $adapter = $this->requireWritableAdapter($file);

        if ($dryRun) {
            $latest = $this->latestContent($file->id);
            $this->assertVersionMatch($latest, $baseVersionId);
            $raw = $this->readRawContent($file, $latest);
            $computed = $adapter->write($file, $raw, $inputFormat, $newContent);
            return [
                'file_id' => $file->id,
                'dry_run' => true,
                'prev_version_id' => $latest?->id ?? 0,
                'version_id' => $latest?->id ?? 0,
                'size' => strlen($computed['raw_content']),
                'summary' => $summary,
                'diff' => $computed['diff'],
                'warnings' => $computed['warnings'],
            ];
        }

        return $this->withFileWriteLock($file->id, function () use ($user, $file, $adapter, $baseVersionId, $inputFormat, $newContent, $summary): array {
            return DB::transaction(function () use ($user, $file, $adapter, $baseVersionId, $inputFormat, $newContent, $summary): array {
                $locked = File::whereId($file->id)->lockForUpdate()->first();
                if (!$locked) {
                    throw new ApiException('文件不存在或已被删除');
                }
                File::permissionFind($locked->id, $user, 1);

                $latest = $this->latestContent($locked->id);
                $this->assertVersionMatch($latest, $baseVersionId);
                $raw = $this->readRawContent($locked, $latest);
                $computed = $adapter->write($locked, $raw, $inputFormat, $newContent);

                $saved = $this->persistContent(
                    $locked,
                    $user,
                    $computed['raw_content'],
                    $computed['plain_text'],
                    self::SOURCE_AI,
                    $summary,
                    $latest?->id ?? 0
                );

                return [
                    'file_id' => $locked->id,
                    'dry_run' => false,
                    'prev_version_id' => $latest?->id ?? 0,
                    'version_id' => $saved->id,
                    'size' => intval($saved->size),
                    'summary' => $summary,
                    'diff' => $computed['diff'],
                    'warnings' => $computed['warnings'],
                ];
            });
        });
    }

    /**
     * 创建新文件并一步写入首版内容（P0 支持 document[md/text]、code、txt）
     *
     * @return array<string, mixed>
     */
    public function create(
        User $user,
        int $pid,
        string $name,
        string $type,
        string $ext = '',
        string $inputFormat = '',
        ?string $content = null,
        string $summary = ''
    ): array {
        $name = trim($name);
        if (mb_strlen($name) < 2) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '文件名称不可以少于2个字');
        }
        if (mb_strlen($name) > 100) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '文件名称最多只能设置100个字');
        }
        if (preg_replace('/[\\\\\/:*?"<>|]/', '', $name) !== $name) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, '文件名称不能包含这些字符：\\/:*?"<>|');
        }

        $type = strtolower(trim($type));
        $ext = strtolower(ltrim(trim($ext), '.'));

        if ($type === 'document') {
            $ext = $ext === 'text' ? 'text' : 'md';
        } elseif ($type === 'mind') {
            $ext = 'mind';
        } elseif ($type === 'drawio') {
            $ext = 'drawio';
        } elseif ($type === 'word') {
            $ext = 'docx';
        } elseif ($type === 'excel') {
            $ext = 'xlsx';
        } elseif ($type === 'ppt') {
            $ext = 'pptx';
        } elseif ($type === 'txt') {
            $ext = $ext ?: 'txt';
        } elseif ($type === 'code') {
            $ext = $ext ?: 'txt';
        } else {
            throw new AiFileException(AiFileException::UNSUPPORTED_TYPE, "暂不支持通过 AI 接口创建 type={$type} 文件");
        }

        $userid = $user->userid;
        if ($pid > 0) {
            if (File::wherePid($pid)->count() >= 300) {
                throw new ApiException('每个文件夹里最多只能创建300个文件或文件夹');
            }
            $parent = File::permissionFind($pid, $user, 1);
            if ($parent->type !== 'folder') {
                throw new AiFileException(AiFileException::FORMAT_INVALID, 'pid 必须是文件夹');
            }
            $userid = $parent->userid;
        } else {
            if (File::whereUserid($user->userid)->wherePid(0)->count() >= 300) {
                throw new ApiException('每个文件夹里最多只能创建300个文件或文件夹');
            }
        }

        $summary = $this->normalizeSummary($summary ?: 'AI 创建文件');

        $result = DB::transaction(function () use ($user, $pid, $userid, $name, $type, $ext, $inputFormat, $content, $summary): array {
            $file = File::createInstance([
                'pid' => $pid,
                'name' => $name,
                'type' => $type,
                'ext' => $ext,
                'userid' => $userid,
                'created_id' => $user->userid,
            ]);
            $file->handleDuplicateName();
            $file->saveBeforePP();

            $saved = null;
            if ($content !== null) {
                if ($this->isOffice($file)) {
                    $office = new OfficeAdapter();
                    $fmt = $inputFormat !== '' ? $inputFormat : 'markdown';
                    $computed = $office->writeToTempFile($file, null, $fmt, $content);
                    try {
                        $saved = $this->persistBinaryFile(
                            $file,
                            $user,
                            $computed['temp_path'],
                            $computed['plain_text'],
                            self::SOURCE_AI,
                            $summary,
                            0,
                            false
                        );
                    } finally {
                        if (is_file($computed['temp_path'])) {
                            @unlink($computed['temp_path']);
                        }
                    }
                } else {
                    $adapter = $this->requireWritableAdapter($file);
                    $fmt = $inputFormat !== '' ? $inputFormat : match ($type) {
                        'document' => $ext === 'text' ? 'markdown' : 'raw',
                        'mind' => 'mind_outline',
                        'drawio' => str_starts_with(ltrim($content), '<') ? 'drawio_xml' : 'mermaid',
                        default => 'raw',
                    };
                    $computed = $adapter->write($file, '', $fmt, $content);
                    $saved = $this->persistContent(
                        $file,
                        $user,
                        $computed['raw_content'],
                        $computed['plain_text'],
                        self::SOURCE_AI,
                        $summary,
                        0,
                        false
                    );
                }
            }

            $fresh = File::find($file->id) ?: $file;
            return ['file' => $fresh, 'content' => $saved];
        });

        /** @var File $createdFile */
        $createdFile = $result['file'];
        /** @var FileContent|null $savedContent */
        $savedContent = $result['content'];

        $createdFile->pushMsg('add', $createdFile);

        return [
            'meta' => $this->buildMeta($createdFile, 1000, $savedContent),
            'file' => $createdFile->toArray(),
            'version_id' => $savedContent?->id ?? 0,
        ];
    }

    /**
     * 一键撤销至指定历史版本（严格校验写权限）
     *
     * @return array<string, mixed>
     */
    public function rollback(User $user, int $fileId, int $targetVersionId, string $summary = ''): array
    {
        if ($targetVersionId <= 0) {
            throw new AiFileException(AiFileException::FORMAT_INVALID, 'target_version_id 参数错误');
        }
        $file = File::permissionFind($fileId, $user, 1);
        $summary = $this->normalizeSummary($summary ?: '撤销 AI 修改');

        return $this->withFileWriteLock($file->id, function () use ($user, $file, $targetVersionId, $summary): array {
            return DB::transaction(function () use ($user, $file, $targetVersionId, $summary): array {
                $locked = File::whereId($file->id)->lockForUpdate()->first();
                if (!$locked) {
                    throw new ApiException('文件不存在或已被删除');
                }
                File::permissionFind($locked->id, $user, 1);

                $history = FileContent::whereFid($locked->id)->whereId($targetVersionId)->first();
                if (!$history) {
                    throw new ApiException('历史数据不存在或已被删除');
                }

                $latest = $this->latestContent($locked->id);
                $prevId = $latest?->id ?? 0;

                $replicated = $history->replicate();
                $replicated->userid = $user->userid;
                $replicated->source = self::SOURCE_AI_ROLLBACK;
                $replicated->summary = $summary;
                $replicated->save();

                $locked->size = intval($replicated->size);
                $locked->updated_at = Carbon::now();
                $locked->save();

                $this->notifyContentChange($locked, $user, self::SOURCE_AI_ROLLBACK, intval($replicated->id), $prevId, $summary, $targetVersionId);
                $this->syncSearchSafe($locked);

                return [
                    'file_id' => $locked->id,
                    'prev_version_id' => $prevId,
                    'version_id' => intval($replicated->id),
                    'restored_from_id' => $targetVersionId,
                    'size' => intval($replicated->size),
                    'summary' => $summary,
                ];
            });
        });
    }

    /**
     * 读取任务附件或消息文件
     *
     * @return array<string, mixed>
     */
    public function attachment(User $user, string $entityType, int $entityId, int $offset = 0, int $limit = 50000): array
    {
        return AttachmentAdapter::readAttachment($user, $entityType, $entityId, $offset, $limit);
    }

    private function resolveAdapter(File $file): ?FileAdapterInterface
    {
        return match ($file->type) {
            'document' => new DocumentAdapter(),
            'code', 'txt' => new TextAdapter(),
            'mind' => new MindAdapter(),
            'drawio' => new DrawioAdapter(),
            default => null,
        };
    }

    private function isOffice(File $file): bool
    {
        return in_array($file->type, ['word', 'excel', 'ppt'], true);
    }

    private function storedRelPath(?FileContent $content): ?string
    {
        if (!$content) {
            return null;
        }
        $decoded = Base::json2array($content->content ?: []);
        $url = (string) ($decoded['url'] ?? '');
        return $url !== '' ? $url : null;
    }

    /**
     * @param array<int, array<string, mixed>> $operations
     * @return array<string, mixed>
     */
    private function patchOffice(
        User $user,
        File $file,
        int $baseVersionId,
        array $operations,
        bool $dryRun,
        string $summary,
        string $conflictPolicy
    ): array {
        $office = new OfficeAdapter();
        $policy = strtolower(trim($conflictPolicy)) === 'copy' ? 'copy' : 'reject';

        if ($dryRun) {
            $latest = $this->latestContent($file->id);
            $this->assertVersionMatch($latest, $baseVersionId);
            $diskPath = OfficeAdapter::resolveDiskPath($file, $this->storedRelPath($latest));
            $computed = $office->patchToTempFile($file, $diskPath, $operations);
            $size = filesize($computed['temp_path']) ?: 0;
            @unlink($computed['temp_path']);
            $warnings = $computed['warnings'];
            $editors = $office->activeEditors($file);
            if (!empty($editors)) {
                $warnings[] = '当前有 ' . count($editors) . ' 位成员正在在线编辑此 Office 文件，正式写入需关闭编辑器或指定 conflict_policy=copy 另存副本。';
            }
            return [
                'file_id' => $file->id,
                'dry_run' => true,
                'prev_version_id' => $latest?->id ?? 0,
                'version_id' => $latest?->id ?? 0,
                'size' => $size,
                'applied_ops' => $computed['applied_ops'],
                'summary' => $summary,
                'diff' => $computed['diff'],
                'warnings' => $warnings,
            ];
        }

        return $this->withFileWriteLock($file->id, function () use ($user, $file, $office, $baseVersionId, $operations, $summary, $policy): array {
            $editors = $office->activeEditors($file);
            if (!empty($editors) && $policy === 'reject') {
                throw new AiFileException(
                    AiFileException::OFFICE_EDITING_ACTIVE,
                    '该 Office 文件当前正在被在线编辑，请先保存关闭或使用 conflict_policy=copy 另存副本',
                    ['active_editors' => $editors]
                );
            }

            return DB::transaction(function () use ($user, $file, $office, $baseVersionId, $operations, $summary, $editors, $policy): array {
                $locked = File::whereId($file->id)->lockForUpdate()->first();
                if (!$locked) {
                    throw new ApiException('文件不存在或已被删除');
                }
                File::permissionFind($locked->id, $user, 1);

                $latest = $this->latestContent($locked->id);
                $this->assertVersionMatch($latest, $baseVersionId);
                $diskPath = OfficeAdapter::resolveDiskPath($locked, $this->storedRelPath($latest));
                $computed = $office->patchToTempFile($locked, $diskPath, $operations);

                try {
                    if (!empty($editors) && $policy === 'copy') {
                        return $this->saveOfficeAsCopy($locked, $user, $computed['temp_path'], $computed['plain_text'], $summary, $computed['diff'], $computed['warnings'], $computed['applied_ops']);
                    }
                    $saved = $this->persistBinaryFile($locked, $user, $computed['temp_path'], $computed['plain_text'], self::SOURCE_AI, $summary, $latest?->id ?? 0);
                    return [
                        'file_id' => $locked->id,
                        'dry_run' => false,
                        'prev_version_id' => $latest?->id ?? 0,
                        'version_id' => $saved->id,
                        'size' => intval($saved->size),
                        'applied_ops' => $computed['applied_ops'],
                        'summary' => $summary,
                        'diff' => $computed['diff'],
                        'warnings' => $computed['warnings'],
                    ];
                } finally {
                    if (is_file($computed['temp_path'])) {
                        @unlink($computed['temp_path']);
                    }
                }
            });
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function writeOffice(
        User $user,
        File $file,
        int $baseVersionId,
        string $inputFormat,
        string $newContent,
        bool $dryRun,
        string $summary,
        string $conflictPolicy
    ): array {
        $office = new OfficeAdapter();
        $policy = strtolower(trim($conflictPolicy)) === 'copy' ? 'copy' : 'reject';

        if ($dryRun) {
            $latest = $this->latestContent($file->id);
            $this->assertVersionMatch($latest, $baseVersionId);
            $stored = $this->storedRelPath($latest);
            $computed = $office->writeToTempFile($file, $stored ? public_path($stored) : null, $inputFormat, $newContent);
            $size = filesize($computed['temp_path']) ?: 0;
            @unlink($computed['temp_path']);
            $warnings = $computed['warnings'];
            $editors = $office->activeEditors($file);
            if (!empty($editors)) {
                $warnings[] = '当前有 ' . count($editors) . ' 位成员正在在线编辑此 Office 文件，正式写入需关闭编辑器或指定 conflict_policy=copy 另存副本。';
            }
            return [
                'file_id' => $file->id,
                'dry_run' => true,
                'prev_version_id' => $latest?->id ?? 0,
                'version_id' => $latest?->id ?? 0,
                'size' => $size,
                'summary' => $summary,
                'diff' => $computed['diff'],
                'warnings' => $warnings,
            ];
        }

        return $this->withFileWriteLock($file->id, function () use ($user, $file, $office, $baseVersionId, $inputFormat, $newContent, $summary, $policy): array {
            $editors = $office->activeEditors($file);
            if (!empty($editors) && $policy === 'reject') {
                throw new AiFileException(
                    AiFileException::OFFICE_EDITING_ACTIVE,
                    '该 Office 文件当前正在被在线编辑，请先保存关闭或使用 conflict_policy=copy 另存副本',
                    ['active_editors' => $editors]
                );
            }

            return DB::transaction(function () use ($user, $file, $office, $baseVersionId, $inputFormat, $newContent, $summary, $editors, $policy): array {
                $locked = File::whereId($file->id)->lockForUpdate()->first();
                if (!$locked) {
                    throw new ApiException('文件不存在或已被删除');
                }
                File::permissionFind($locked->id, $user, 1);

                $latest = $this->latestContent($locked->id);
                $this->assertVersionMatch($latest, $baseVersionId);
                $stored = $this->storedRelPath($latest);
                $computed = $office->writeToTempFile($locked, $stored ? public_path($stored) : null, $inputFormat, $newContent);

                try {
                    if (!empty($editors) && $policy === 'copy') {
                        return $this->saveOfficeAsCopy($locked, $user, $computed['temp_path'], $computed['plain_text'], $summary, $computed['diff'], $computed['warnings']);
                    }
                    $saved = $this->persistBinaryFile($locked, $user, $computed['temp_path'], $computed['plain_text'], self::SOURCE_AI, $summary, $latest?->id ?? 0);
                    return [
                        'file_id' => $locked->id,
                        'dry_run' => false,
                        'prev_version_id' => $latest?->id ?? 0,
                        'version_id' => $saved->id,
                        'size' => intval($saved->size),
                        'summary' => $summary,
                        'diff' => $computed['diff'],
                        'warnings' => $computed['warnings'],
                    ];
                } finally {
                    if (is_file($computed['temp_path'])) {
                        @unlink($computed['temp_path']);
                    }
                }
            });
        });
    }

    /**
     * OnlyOffice 在线冲突且 conflict_policy=copy 时，将结果另存为同目录副本，避免破坏协同会话
     *
     * @param array<string, mixed> $diff
     * @param string[] $warnings
     * @return array<string, mixed>
     */
    private function saveOfficeAsCopy(
        File $origin,
        User $user,
        string $tempPath,
        string $plainText,
        string $summary,
        array $diff,
        array $warnings,
        ?int $appliedOps = null
    ): array {
        $copyName = mb_substr($origin->name, 0, 90) . ' (AI修改)';
        $copy = File::createInstance([
            'cid' => $origin->id,
            'pid' => $origin->pid,
            'name' => $copyName,
            'type' => $origin->type,
            'ext' => $origin->ext,
            'userid' => $origin->userid,
            'created_id' => $user->userid,
        ]);
        $copy->handleDuplicateName();
        $copy->saveBeforePP();

        $saved = $this->persistBinaryFile($copy, $user, $tempPath, $plainText, self::SOURCE_AI, $summary ?: '在线编辑冲突，另存为 AI 副本', 0, false);
        $fresh = File::find($copy->id) ?: $copy;
        $fresh->pushMsg('add', $fresh);

        $warnings[] = "原文件当前正在被在线编辑，已自动另存为新副本「{$fresh->name}」（ID: {$fresh->id}）。";

        return array_filter([
            'file_id' => $fresh->id,
            'copied_from_file_id' => $origin->id,
            'copied_name' => $fresh->name,
            'dry_run' => false,
            'prev_version_id' => 0,
            'version_id' => $saved->id,
            'size' => intval($saved->size),
            'applied_ops' => $appliedOps,
            'summary' => $summary,
            'diff' => $diff,
            'warnings' => $warnings,
        ], fn ($v) => $v !== null);
    }

    private function persistBinaryFile(
        File $file,
        User $user,
        string $tempPath,
        string $plainText,
        string $source,
        string $summary,
        int $prevVersionId,
        bool $notify = true
    ): FileContent {
        $hash = md5_file($tempPath) ?: md5(uniqid((string) $file->id, true));
        $path = 'uploads/file/' . $file->type . '/' . date('Ym') . '/' . $file->id . '/' . $hash;
        $savePath = public_path($path);
        Base::makeDir(dirname($savePath));
        if (!@rename($tempPath, $savePath)) {
            copy($tempPath, $savePath);
            @unlink($tempPath);
        }

        $content = FileContent::createInstance([
            'fid' => $file->id,
            'content' => [
                'type' => $file->ext,
                'url' => $path,
            ],
            'text' => $plainText,
            'size' => filesize($savePath) ?: 0,
            'userid' => $user->userid,
            'source' => $source,
            'summary' => $summary !== '' ? $summary : null,
        ]);
        $content->save();

        $file->size = intval($content->size);
        $file->updated_at = Carbon::now();
        $file->save();

        if ($notify) {
            $file->pushMsg('update', $file);
            $this->notifyContentChange($file, $user, $source, intval($content->id), $prevVersionId, $summary);
        }
        $this->syncSearchSafe($file);

        return $content;
    }

    private function requireWritableAdapter(File $file): FileAdapterInterface
    {
        $adapter = $this->resolveAdapter($file);
        if (!$adapter) {
            throw new AiFileException(
                AiFileException::UNSUPPORTED_TYPE,
                "文件类型 {$file->type} 暂不支持通过 AI 写接口修改"
            );
        }
        return $adapter;
    }

    private function latestContent(int $fileId): ?FileContent
    {
        return FileContent::whereFid($fileId)->orderByDesc('id')->first();
    }

    private function readRawContent(File $file, ?FileContent $content): string
    {
        if (!$content) {
            return '';
        }
        $decoded = Base::json2array($content->content ?: []);
        $url = (string) ($decoded['url'] ?? '');
        if ($url === '') {
            return '';
        }
        $fullPath = public_path($url);
        if (!is_file($fullPath)) {
            return '';
        }
        $raw = file_get_contents($fullPath);
        return $raw === false ? '' : $raw;
    }

    private function assertVersionMatch(?FileContent $latest, int $baseVersionId): void
    {
        $currentId = $latest?->id ?? 0;
        if ($baseVersionId !== $currentId) {
            throw new AiFileException(
                AiFileException::VERSION_CONFLICT,
                '文件已被更新，请重新读取最新版本后再修改',
                [
                    'current_version_id' => $currentId,
                    'base_version_id' => $baseVersionId,
                    'updated_by' => $latest?->userid ?? 0,
                    'updated_at' => $latest?->created_at?->toDateTimeString() ?? '',
                ]
            );
        }
    }

    private function persistContent(
        File $file,
        User $user,
        string $contentString,
        string $plainText,
        string $source,
        string $summary,
        int $prevVersionId,
        bool $notify = true
    ): FileContent {
        $path = 'uploads/file/' . $file->type . '/' . date('Ym') . '/' . $file->id . '/' . md5($contentString);
        $savePath = public_path($path);
        Base::makeDir(dirname($savePath));
        file_put_contents($savePath, $contentString);

        $content = FileContent::createInstance([
            'fid' => $file->id,
            'content' => [
                'type' => $file->ext,
                'url' => $path,
            ],
            'text' => $plainText,
            'size' => filesize($savePath) ?: strlen($contentString),
            'userid' => $user->userid,
            'source' => $source,
            'summary' => $summary !== '' ? $summary : null,
        ]);
        $content->save();

        $file->size = intval($content->size);
        $file->updated_at = Carbon::now();
        $file->save();

        if ($notify) {
            $this->notifyContentChange($file, $user, $source, intval($content->id), $prevVersionId, $summary);
        }
        $this->syncSearchSafe($file);

        return $content;
    }

    private function notifyContentChange(
        File $file,
        User $user,
        string $source,
        int $versionId,
        int $prevVersionId,
        string $summary,
        int $restoredFromId = 0
    ): void {
        $payload = [
            'id' => $file->id,
            'source' => $source,
            'version_id' => $versionId,
            'prev_version_id' => $prevVersionId,
            'summary' => $summary,
            'operator_id' => $user->userid,
        ];
        if ($restoredFromId > 0) {
            $payload['restored_from_id'] = $restoredFromId;
        }
        // AI 修改或卡片按钮触发的变更必须通知包括发起者自身在内的所有在线窗口，确保编辑器即时同步刷新
        $file->pushMsg('content', $payload, null, false);
    }

    private function syncSearchSafe(File $file): void
    {
        try {
            ManticoreFile::sync($file);
        } catch (\Throwable $e) {
            Log::warning('FileAiService Manticore sync failed: ' . $e->getMessage(), ['file_id' => $file->id]);
        }
    }

    /**
     * @template T
     * @param callable(): T $callback
     * @return T
     */
    private function withFileWriteLock(int $fileId, callable $callback): mixed
    {
        try {
            return Lock::withLock("file:ai:write:{$fileId}", $callback, 15000, 15000);
        } catch (\Throwable $e) {
            if (str_contains($e->getMessage(), 'Failed to acquire lock')) {
                throw new AiFileException(AiFileException::VERSION_CONFLICT, '文件正在保存中，请稍后重试');
            }
            throw $e;
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function buildMeta(File $file, int $permission, ?FileContent $content): array
    {
        return [
            'file_id' => $file->id,
            'name' => $file->name,
            'type' => $file->type,
            'ext' => $file->ext,
            'permission' => $permission,
            'version_id' => $content?->id ?? 0,
            'updated_at' => $file->updated_at ? Carbon::parse($file->updated_at)->toDateTimeString() : '',
            'size' => intval($file->size),
        ];
    }

    private function normalizeSummary(string $summary): string
    {
        return mb_substr(trim($summary), 0, self::MAX_SUMMARY_LENGTH);
    }
}
