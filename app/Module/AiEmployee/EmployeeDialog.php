<?php

namespace App\Module\AiEmployee;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\User;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogConfig;
use App\Models\WebSocketDialogUser;
use App\Module\Base;
use App\Module\Doo;

/**
 * 员工私聊的会话状态：能不能继续发、能切换到哪些模型和权限模式（按会话 + 成员记住）
 */
class EmployeeDialog
{
    private const MODEL_CONFIG = 'ai_model';

    /**
     * 私聊里对方的 AI 账号；不用 dialogUserBuilder，它会漏掉已停用的账号
     *
     * @param WebSocketDialog $dialog
     * @param int $userid 当前成员
     * @return User|null 不是 AI 私聊时为 null
     */
    public static function botOf(WebSocketDialog $dialog, int $userid): ?User
    {
        if ($dialog->type !== 'user') {
            return null;
        }
        $botId = WebSocketDialogUser::whereDialogId($dialog->id)->where('userid', '!=', $userid)->value('userid');
        $bot = $botId ? User::whereUserid($botId)->whereBot(1)->first() : null;
        return $bot?->isAiBot() ? $bot : null;
    }

    /**
     * @param WebSocketDialog $dialog
     * @param User $user 当前成员
     * @param User $bot 对方的 AI 账号
     * @return array{readonly: string, model: array|null, models: array, mode: string, modes: string[]} readonly 为空表示可以继续发；modes 是能选的权限模式
     */
    public static function state(WebSocketDialog $dialog, User $user, User $bot): array
    {
        $employee = EmployeeService::byBot(intval($bot->userid));
        if (!self::usable($employee, $user)) {
            return ['readonly' => Doo::translate('继续对话请找 AI 助手'), 'model' => null, 'models' => [], 'mode' => '', 'modes' => []];
        }
        $setting = EmployeeService::modelSetting();
        $models = EmployeeModel::options($employee->model, $setting);
        return [
            'readonly' => '',
            'model' => EmployeeModel::resolve($employee->model, $setting, self::selected($dialog, intval($user->userid))),
            'models' => array_map(fn($model) => $model + ['source' => Doo::translate(EmployeeModel::SOURCE_NAMES[$model['type']])], $models),
            'mode' => EmployeeMode::effective($employee, $dialog, intval($user->userid)),
            'modes' => EmployeeMode::options($employee),
        ];
    }

    /**
     * 会话数据里员工私聊的部分：只读文案、快捷菜单（选择模型排在最前）
     *
     * @param array $data 会话数据，已有 quick_msgs
     * @param int $userid 当前成员
     * @param int $botId 对方的 AI 账号
     * @return array
     */
    public static function format(array $data, int $userid, int $botId): array
    {
        $user = User::whereUserid($userid)->first();
        $bot = User::whereUserid($botId)->first();
        $dialog = WebSocketDialog::find($data['id']);
        if (!$user || !$bot || !$dialog) {
            return $data;
        }
        $state = self::state($dialog, $user, $bot);
        $data['ai_readonly'] = $state['readonly'];
        if ($state['readonly']) {
            $data['quick_msgs'] = array_values(array_filter(
                $data['quick_msgs'],
                fn($item) => $item['key'] === '~ai-session-history'
            ));
        } elseif ($state['model']) {
            // value = 来源/模型名，按第一个斜杠拆开；group 是来源名，客户端按它分组，选项和选中后只显示模型名
            // 权限模式和模型放在同一个快捷项里：mode 当前模式，modes 能选的模式
            array_unshift($data['quick_msgs'], [
                'key' => '~ai-model-select',
                'label' => Doo::translate('选择模型'),
                'config' => [
                    'mode' => $state['mode'],
                    'modes' => $state['modes'],
                    'model' => "{$state['model']['type']}/{$state['model']['name']}",
                    'models' => array_map(fn($model) => [
                        'value' => "{$model['type']}/{$model['name']}",
                        'label' => $model['label'],
                        'group' => $model['source'],
                    ], $state['models']),
                ],
            ]);
        }
        return $data;
    }

    /**
     * 往 AI 私聊里发消息前调用：只读对管理员同样生效
     *
     * @param User $user
     * @param User $bot
     * @return void
     */
    public static function assertWritable(User $user, User $bot): void
    {
        if (!self::usable(EmployeeService::byBot(intval($bot->userid)), $user)) {
            throw new ApiException('继续对话请找 AI 助手');
        }
    }

    public static function selectModel(WebSocketDialog $dialog, User $user, User $bot, string $type, string $name): array
    {
        $employee = EmployeeService::byBot(intval($bot->userid));
        if (!self::usable($employee, $user)) {
            throw new ApiException('继续对话请找 AI 助手');
        }
        $wanted = ['type' => $type, 'name' => $name];
        $model = EmployeeModel::resolve($employee->model, EmployeeService::modelSetting(), $wanted);
        if (!$model || $model['type'] !== $type || $model['name'] !== $name) {
            throw new ApiException('不能切换到这个模型');
        }
        $where = ['dialog_id' => $dialog->id, 'userid' => $user->userid, 'type' => self::MODEL_CONFIG];
        $config = WebSocketDialogConfig::where($where)->first() ?: WebSocketDialogConfig::createInstance($where);
        $config->updateInstance(['value' => $wanted]);
        $config->save();
        return $model;
    }

    public static function selectMode(WebSocketDialog $dialog, User $user, User $bot, string $mode): string
    {
        $employee = EmployeeService::byBot(intval($bot->userid));
        if (!self::usable($employee, $user)) {
            throw new ApiException('继续对话请找 AI 助手');
        }
        return EmployeeMode::select($dialog, $user, $employee, $mode);
    }

    /**
     * 成员在这个会话里选过的模型
     *
     * @param WebSocketDialog $dialog
     * @param int $userid
     * @return array|null
     */
    public static function selected(WebSocketDialog $dialog, int $userid): ?array
    {
        $value = WebSocketDialogConfig::where([
            'dialog_id' => $dialog->id,
            'userid' => $userid,
            'type' => self::MODEL_CONFIG,
        ])->value('value');
        return Base::json2array($value) ?: null;
    }

    private static function usable(?AiEmployee $employee, User $user): bool
    {
        return $employee !== null
            && EmployeeAccess::canUse($employee, intval($user->userid), EmployeeAccess::departmentIds($user));
    }
}
