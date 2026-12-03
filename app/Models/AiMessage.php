<?php

namespace App\Models;

use App\Module\Base;

/**
 * AI 助手消息；parts 为前后端共用的内容契约（text/reasoning/tool/confirm/card/image…）
 *
 * @property int $id
 * @property int $conversation_id
 * @property int $userid
 * @property string $role
 * @property string|null $parts
 * @property string|null $page_context
 * @property string $status
 * @property string $run_id
 * @property string $model
 * @property string|null $usage
 * @property string $error
 * @property string $feedback
 * @property string $feedback_reason
 * @property \Carbon\Carbon $created_at
 * @property \Carbon\Carbon $updated_at
 * @mixin \Eloquent
 */
class AiMessage extends AbstractModel
{
    protected $table = 'ai_messages';

    const STATUS_PENDING = 'pending';
    const STATUS_STREAMING = 'streaming';
    const STATUS_WAITING = 'waiting_confirm';
    const STATUS_DONE = 'done';
    const STATUS_ERROR = 'error';
    const STATUS_CANCELLED = 'cancelled';

    /** 仍在生成（含等待确认） */
    const ACTIVE = [self::STATUS_PENDING, self::STATUS_STREAMING, self::STATUS_WAITING];

    public function isActive(): bool
    {
        return in_array($this->status, self::ACTIVE, true);
    }

    public function partsArray(): array
    {
        return Base::json2array($this->parts);
    }

    /** 消息里的纯文本（播种历史、标题用） */
    public function plainText(): string
    {
        $texts = [];
        foreach ($this->partsArray() as $part) {
            if (($part['type'] ?? '') === 'text' && !empty($part['text'])) {
                $texts[] = $part['text'];
            }
        }
        return trim(implode("\n", $texts));
    }

    public function toClient(): array
    {
        $parts = $this->partsArray();
        foreach ($parts as &$part) {
            if (($part['type'] ?? '') === 'image' && !empty($part['path'])) {
                $part['url'] = Base::fillUrl($part['path']);
            }
        }
        unset($part);
        return [
            'id' => $this->id,
            'conversation_id' => $this->conversation_id,
            'role' => $this->role,
            'parts' => $parts,
            'page_context' => $this->page_context ? Base::json2array($this->page_context) : null,
            'status' => $this->status,
            'run_id' => $this->run_id,
            'model' => $this->model,
            'usage' => $this->usage ? Base::json2array($this->usage) : null,
            'error' => $this->error,
            'feedback' => $this->feedback,
            'created_at' => $this->created_at?->toDateTimeString(),
        ];
    }
}
