<?php

namespace App\Models;

/**
 * AI 执行的写操作 / 危险操作审计
 *
 * @property int $id
 * @property int $userid
 * @property int $message_id
 * @property int $dialog_msg_id
 * @property string $run_id
 * @property string $command
 * @property string|null $args
 * @property string $risk
 * @property int $confirmed_by
 * @property bool $ok
 * @property string $error
 * @property string|null $undo
 * @property \Carbon\Carbon|null $undone_at
 * @property \Carbon\Carbon $created_at
 * @property \Carbon\Carbon $updated_at
 * @mixin \Eloquent
 */
class AiAction extends AbstractModel
{
    protected $table = 'ai_actions';
}
