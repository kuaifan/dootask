<?php

namespace App\Module\AiFile\Adapters;

use App\Models\File;

/**
 * AI 文件适配器统一契约（按文件类型拆分实现，保持无状态以适配 Swoole 常驻进程）
 */
interface FileAdapterInterface
{
    /**
     * 当前文件支持的能力列表，如 ['read', 'patch', 'write', 'rollback']
     *
     * @return string[]
     */
    public function capabilities(File $file, int $permission): array;

    /**
     * 获取低 token 文件大纲与统计
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public function outline(File $file, string $rawContent, array $options = []): array;

    /**
     * 分片或按视图读取文件内容
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public function read(File $file, string $rawContent, array $options = []): array;

    /**
     * 计算局部修改结果（不落盘，由 FileAiService 统一处理锁、版本与写盘）
     *
     * @param array<int, array<string, mixed>> $operations
     * @return array{raw_content: string, plain_text: string, applied_ops: int, diff: array<string, mixed>, warnings: string[]}
     */
    public function patch(File $file, string $rawContent, array $operations): array;

    /**
     * 计算整篇覆盖写结果（含格式转换与安全净化）
     *
     * @return array{raw_content: string, plain_text: string, diff: array<string, mixed>, warnings: string[]}
     */
    public function write(File $file, string $rawContent, string $inputFormat, string $newContent): array;
}
