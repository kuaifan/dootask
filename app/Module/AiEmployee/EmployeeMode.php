<?php

namespace App\Module\AiEmployee;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogConfig;

/**
 * 权限模式：员工替成员动手前要不要先问
 *
 * - ro 只读：只查询；auto 自动：删除、代发消息、改其他应用数据前确认；full 完全允许：都不确认
 * - 成员在员工私聊（含 AI 助手浮窗）里选，按会话 + 成员记住，默认自动
 * - 管理员给每个员工设最高允许（scope.mode），默认自动；成员选的超过最高时按最高
 * - 群里 @ 员工按自动（不超过最高）；主动消息、接任务等后台运行不受影响
 * - 真正的拦截在 AI 插件执行命令处，这里只决定传哪个模式
 */
class EmployeeMode
{
    public const RO = 'ro';
    public const AUTO = 'auto';
    public const FULL = 'full';
    public const ALL = [self::RO, self::AUTO, self::FULL];

    private const CONFIG = 'ai_mode';

    /**
     * 管理员设的最高允许
     */
    public static function cap(AiEmployee $employee): string
    {
        $mode = $employee->scope['mode'] ?? '';
        return in_array($mode, self::ALL, true) ? $mode : self::AUTO;
    }

    /**
     * 成员能选的模式（不超过最高允许）
     *
     * @return string[]
     */
    public static function options(AiEmployee $employee): array
    {
        return array_slice(self::ALL, 0, array_search(self::cap($employee), self::ALL, true) + 1);
    }

    /**
     * 这次运行用的模式
     *
     * @param AiEmployee $employee
     * @param WebSocketDialog $dialog
     * @param int $userid 发起人
     * @return string
     */
    public static function effective(AiEmployee $employee, WebSocketDialog $dialog, int $userid): string
    {
        $wanted = $dialog->type === 'group' ? self::AUTO : (self::selected($dialog, $userid) ?? self::AUTO);
        return self::lower($wanted, self::cap($employee));
    }

    /**
     * 成员在员工私聊里切换模式
     */
    public static function select(WebSocketDialog $dialog, User $user, AiEmployee $employee, string $mode): string
    {
        if (!in_array($mode, self::options($employee), true)) {
            throw new ApiException('不能切换到这个权限');
        }
        $where = ['dialog_id' => $dialog->id, 'userid' => $user->userid, 'type' => self::CONFIG];
        $config = WebSocketDialogConfig::where($where)->first() ?: WebSocketDialogConfig::createInstance($where);
        $config->updateInstance(['value' => $mode]);
        $config->save();
        return $mode;
    }

    /**
     * 管理员保存员工时的最高允许
     */
    public static function normalize($value): string
    {
        return in_array($value, self::ALL, true) ? $value : self::AUTO;
    }

    private static function selected(WebSocketDialog $dialog, int $userid): ?string
    {
        $value = WebSocketDialogConfig::where([
            'dialog_id' => $dialog->id,
            'userid' => $userid,
            'type' => self::CONFIG,
        ])->value('value');
        return in_array($value, self::ALL, true) ? $value : null;
    }

    private static function lower(string $a, string $b): string
    {
        return self::ALL[min(array_search($a, self::ALL, true), array_search($b, self::ALL, true))];
    }
}
