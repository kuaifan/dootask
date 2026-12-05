<?php

namespace App\Module\AiFile;

use App\Exceptions\ApiException;

/**
 * AI 文件操作结构化异常，携带机器可读的错误码与上下文（供 doo CLI 与前端精确分流）
 */
class AiFileException extends ApiException
{
    public const VERSION_CONFLICT = 'version_conflict';
    public const PATCH_NOT_MATCHED = 'patch_not_matched';
    public const OFFICE_EDITING_ACTIVE = 'office_editing_active';
    public const FORMAT_INVALID = 'format_invalid';
    public const PERMISSION_DENIED = 'permission_denied';
    public const UNSUPPORTED_TYPE = 'unsupported_type';

    private string $errorCode;
    /** @var array<string, mixed> */
    private array $extra;

    /**
     * @param string $errorCode
     * @param string $message
     * @param array<string, mixed> $extra
     */
    public function __construct(string $errorCode, string $message, array $extra = [])
    {
        parent::__construct($message);
        $this->errorCode = $errorCode;
        $this->extra = $extra;
    }

    public function getErrorCode(): string
    {
        return $this->errorCode;
    }

    /**
     * @return array<string, mixed>
     */
    public function toErrorData(): array
    {
        return array_merge(['code' => $this->errorCode], $this->extra);
    }
}
