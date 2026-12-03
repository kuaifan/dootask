<?php

namespace App\Module\AiEmployee;

use App\Exceptions\ApiException;
use App\Models\AiEmployee;
use App\Models\User;
use App\Module\Apps;
use App\Module\Base;
use App\Module\Doo;
use Illuminate\Support\Collection;

/**
 * 员工的读写：底层是机器人账号，名称和头像写在账号上，其余写在 ai_employees
 *
 * 员工只能停用、不能删除：删掉账号会丢掉私聊和群里的历史。
 */
class EmployeeService
{
    private const ASSISTANT_KEY = 'ai-dooai';
    private const ASSISTANT_NAME = 'AI 助手';
    private const ASSISTANT_INTRO = '每个人的默认助手：问答、建任务、写汇报、找文件、带路。';
    private const ASSISTANT_SKILLS = ['help', 'task', 'message', 'report', 'file', 'follow_up', 'admin', 'mcp:*'];
    private const INSTRUCTIONS_MAX = 20000;
    private const RUN_LIMIT_RULES_MAX = 50;

    /**
     * 取 AI 助手，没有时补建（全新安装、以前没有 Doo AI 机器人的实例）
     *
     * @return AiEmployee|null
     */
    public static function ensureAssistant(): ?AiEmployee
    {
        $assistant = AiEmployee::where('preset', AiEmployee::PRESET_ASSISTANT)->first();
        if ($assistant) {
            return $assistant;
        }
        $bot = User::botGetOrCreate(self::ASSISTANT_KEY, self::nameFields(self::ASSISTANT_NAME) + ['disable_at' => null]);
        if (!$bot) {
            return null;
        }
        AiEmployee::createInstance([
            'userid' => $bot->userid,
            'preset' => AiEmployee::PRESET_ASSISTANT,
            'intro' => self::ASSISTANT_INTRO,
            'skills' => self::ASSISTANT_SKILLS,
            'model' => ['default' => ['type' => 'dooai', 'name' => ''], 'range' => EmployeeModel::RANGE_ALL],
            'scope' => ['users' => ['type' => EmployeeAccess::USERS_ALL], 'mention' => true],
            'status' => 1,
        ])->saveOrIgnore(); // 并发补建时以先写入的为准
        return AiEmployee::where('preset', AiEmployee::PRESET_ASSISTANT)->first();
    }

    public static function byBot(int $userid): ?AiEmployee
    {
        return AiEmployee::where('userid', $userid)->first();
    }

    /**
     * 成员现在能用的员工：在工作范围内，并且有能用的模型
     *
     * @param User $user
     * @return Collection<int, AiEmployee> AI 助手在最前
     */
    public static function availableFor(User $user): Collection
    {
        if (!Apps::isInstalled('ai')) {
            return collect();
        }
        self::ensureAssistant();
        $setting = self::modelSetting();
        $departmentIds = EmployeeAccess::departmentIds($user);
        return self::all()->filter(function (AiEmployee $employee) use ($user, $setting, $departmentIds) {
            return EmployeeAccess::canUse($employee, intval($user->userid), $departmentIds)
                && EmployeeModel::resolve($employee->model, $setting) !== null;
        })->values();
    }

    /**
     * 不该出现在这个成员的联系人和 @ 候选里的 AI 账号：退役的旧机器人、没被允许或暂时用不了的员工
     *
     * @param User $user
     * @param bool $mention 是否用于 @ 候选
     * @return int[]
     */
    public static function hiddenBotIds(User $user, bool $mention = false): array
    {
        $shown = self::availableFor($user)
            ->filter(fn(AiEmployee $employee) => !$mention || EmployeeAccess::canMention($employee))
            ->pluck('userid')->all();
        return User::whereBot(1)->where('email', 'like', 'ai-%@bot.system')
            ->whereNotIn('userid', $shown)
            ->pluck('userid')->all();
    }

    /**
     * @return Collection<int, AiEmployee> AI 助手在最前，其余按创建顺序
     */
    public static function all(): Collection
    {
        return AiEmployee::orderBy('id')->get()
            ->sortByDesc(fn(AiEmployee $employee) => $employee->isAssistant())
            ->values();
    }

    /**
     * 新建员工
     *
     * @param array $params name、avatar、intro、preset、skills、model、scope、run_limit、instructions
     * @return AiEmployee
     */
    public static function create(array $params): AiEmployee
    {
        $preset = (string)($params['preset'] ?? '');
        if (!in_array($preset, ['', AiEmployee::PRESET_PROJECT, AiEmployee::PRESET_RESEARCHER], true)) {
            throw new ApiException('参数错误');
        }
        foreach (['name', 'skills', 'model', 'scope'] as $field) {
            if (!array_key_exists($field, $params)) {
                throw new ApiException('参数错误');
            }
        }
        $account = self::accountFields($params);
        $fields = self::employeeFields($params);
        return AiEmployee::transaction(function () use ($account, $fields, $preset) {
            $bot = User::botGetOrCreate('ai-employee-' . strtolower(Base::generatePassword(12)), $account);
            if (!$bot) {
                throw new ApiException('创建失败');
            }
            $employee = AiEmployee::createInstance($fields + ['userid' => $bot->userid, 'preset' => $preset, 'status' => 1]);
            $employee->save();
            return $employee->refresh(); // 带上表里的默认值
        });
    }

    /**
     * 修改员工，只改传了的字段
     *
     * @param AiEmployee $employee
     * @param array $params 同 create（preset 除外），另有 status
     * @return AiEmployee
     */
    public static function update(AiEmployee $employee, array $params): AiEmployee
    {
        $account = self::accountFields($params);
        $fields = self::employeeFields($params, $employee);
        if (array_key_exists('status', $params)) {
            $fields['status'] = intval($params['status']) === 1 ? 1 : 0;
            if ($fields['status'] === 0 && $employee->isAssistant()) {
                throw new ApiException('AI 助手不能停用');
            }
            if ($fields['status'] === 1) {
                $account['disable_at'] = null; // 转来之前就被停用的机器人
            }
        }
        $bot = User::whereUserid($employee->userid)->first();
        if (!$bot) {
            throw new ApiException('员工不存在');
        }
        return AiEmployee::transaction(function () use ($employee, $bot, $account, $fields) {
            if ($account) {
                $bot->updateInstance($account);
                $bot->save();
            }
            $employee->updateInstance($fields);
            $employee->save();
            return $employee;
        });
    }

    /**
     * 用户管理里停用、删除账号时调用
     *
     * @param User $user
     * @return void
     */
    public static function assertAccountRemovable(User $user): void
    {
        if ($user->bot && self::byBot(intval($user->userid))?->isAssistant()) {
            throw new ApiException('AI 助手不能删除或停用');
        }
    }

    /**
     * 管理页用：名称是库里的原文，另带默认模型现在实际是哪个
     *
     * @param Collection<int, AiEmployee> $employees
     * @return array
     */
    public static function forAdmin(Collection $employees): array
    {
        $bots = User::whereIn('userid', $employees->pluck('userid'))->get()->keyBy('userid');
        $setting = self::modelSetting();
        $list = [];
        foreach ($employees as $employee) {
            if (!$bot = $bots->get($employee->userid)) {
                continue;
            }
            $list[] = [
                'userid' => $employee->userid,
                'name' => $bot->getRawOriginal('nickname'),
                'avatar' => $bot->userimg,
                'preset' => $employee->preset,
                'intro' => $employee->intro,
                'skills' => $employee->skills,
                'model' => $employee->model,
                'current_model' => EmployeeModel::resolve($employee->model, $setting),
                'scope' => array_merge($employee->scope, ['mode' => EmployeeMode::cap($employee)]),
                'run_limit' => $employee->run_limit,
                'run_limit_rules' => $employee->run_limit_rules,
                'instructions' => (string)$employee->instructions,
                'status' => $employee->isActive() ? 1 : 0,
            ];
        }
        return $list;
    }

    /**
     * 成员首页用：只露出简介和自己今天的次数，不带配置
     *
     * @param User $user
     * @param Collection<int, AiEmployee> $employees
     * @return array
     */
    public static function forMember(User $user, Collection $employees): array
    {
        $bots = User::whereIn('userid', $employees->pluck('userid'))->get()->keyBy('userid');
        $departmentIds = EmployeeAccess::departmentIds($user);
        $list = [];
        foreach ($employees as $employee) {
            if (!$bot = $bots->get($employee->userid)) {
                continue;
            }
            $list[] = [
                'userid' => $employee->userid,
                'name' => $bot->nickname,
                'avatar' => $bot->userimg,
                'preset' => $employee->preset,
                'intro' => Doo::translate($employee->intro),
                'today' => EmployeeQuota::today($employee, intval($user->userid), $departmentIds),
            ];
        }
        return $list;
    }

    public static function modelSetting(): array
    {
        $setting = Base::setting('aibotSetting');
        return is_array($setting) ? $setting : [];
    }

    private static function nameFields(string $name): array
    {
        return [
            'nickname' => $name,
            'az' => Base::getFirstCharter($name),
            'pinyin' => Base::cn2pinyin($name),
        ];
    }

    private static function accountFields(array $params): array
    {
        $fields = [];
        if (array_key_exists('name', $params)) {
            $name = trim((string)$params['name']);
            if (mb_strlen($name) < 2 || mb_strlen($name) > 20) {
                throw new ApiException('名称需要 2-20 个字');
            }
            $fields = self::nameFields($name);
        }
        if (array_key_exists('avatar', $params)) {
            $avatar = trim((string)$params['avatar']);
            // avatar/ 下是按名称生成的默认头像，存空才会跟着名称和账号走
            $fields['userimg'] = $avatar === '' || str_contains($avatar, 'avatar/') ? '' : Base::unFillUrl($avatar);
        }
        return $fields;
    }

    private static function employeeFields(array $params, ?AiEmployee $employee = null): array
    {
        $fields = [];
        if (array_key_exists('intro', $params)) {
            $fields['intro'] = trim((string)$params['intro']);
            if (mb_strlen($fields['intro']) > 255) {
                throw new ApiException('简介最多 255 个字');
            }
        }
        if (array_key_exists('skills', $params)) {
            $fields['skills'] = self::skills($params['skills']);
        }
        if (array_key_exists('model', $params)) {
            $fields['model'] = self::model($params['model']);
        }
        if (array_key_exists('scope', $params)) {
            $fields['scope'] = self::scope($params['scope']);
        }
        if (array_key_exists('run_limit', $params)) {
            $fields['run_limit'] = self::runLimit($params['run_limit']);
        }
        if (array_key_exists('run_limit_rules', $params)) {
            $fields['run_limit_rules'] = self::runLimitRules($params['run_limit_rules']);
        }
        if (array_key_exists('instructions', $params)) {
            $instructions = trim((string)$params['instructions']);
            // 转来时带过来的提示词可能更长，没改就放行
            if (mb_strlen($instructions) > self::INSTRUCTIONS_MAX && $instructions !== $employee?->instructions) {
                throw new ApiException('补充说明太长');
            }
            $fields['instructions'] = $instructions === '' ? null : $instructions;
        }
        return $fields;
    }

    private static function skills($value): array
    {
        if (!is_array($value) || count($value) > 100) {
            throw new ApiException('技能参数错误');
        }
        foreach ($value as $key) {
            if (!is_string($key) || !preg_match('/^([a-z_]{1,30}|mcp:(\*|[^\s*]{1,100}))$/', $key)) {
                throw new ApiException('技能参数错误');
            }
        }
        return array_values(array_unique($value));
    }

    private static function model($value): array
    {
        $item = function ($model, bool $nameRequired) {
            $type = is_array($model) ? (string)($model['type'] ?? '') : '';
            $name = is_array($model) ? trim((string)($model['name'] ?? '')) : '';
            if (!array_key_exists($type, EmployeeModel::SOURCE_NAMES) || mb_strlen($name) > 200 || ($nameRequired && $name === '')) {
                throw new ApiException('模型参数错误');
            }
            return ['type' => $type, 'name' => $name];
        };
        $range = is_array($value) ? ($value['range'] ?? null) : null;
        if ($range !== EmployeeModel::RANGE_ALL && (!is_array($range) || count($range) > 500)) {
            throw new ApiException('模型参数错误');
        }
        return [
            'default' => $item($value['default'] ?? null, false),
            'range' => is_array($range) ? array_values(array_map(fn($model) => $item($model, true), $range)) : $range,
        ];
    }

    private static function runLimit($value): int
    {
        return max(0, min(100000, intval($value)));
    }

    /**
     * 上限例外：每条选一些部门或成员，另设上限（0 为不限）
     */
    private static function runLimitRules($value): array
    {
        if (!is_array($value) || count($value) > self::RUN_LIMIT_RULES_MAX) {
            throw new ApiException('上限例外参数错误');
        }
        $ids = fn($list) => array_values(array_unique(array_filter(array_map('intval', is_array($list) ? $list : []))));
        $rules = [];
        foreach ($value as $rule) {
            $rule = is_array($rule) ? $rule : [];
            $item = ['departments' => $ids($rule['departments'] ?? []), 'userids' => $ids($rule['userids'] ?? []), 'limit' => self::runLimit($rule['limit'] ?? 0)];
            if (!$item['departments'] && !$item['userids']) {
                throw new ApiException('请为每条上限例外选择部门或成员');
            }
            $rules[] = $item;
        }
        return $rules;
    }

    private static function scope($value): array
    {
        $users = is_array($value) ? ($value['users'] ?? null) : null;
        $type = is_array($users) ? ($users['type'] ?? '') : '';
        if ($type === EmployeeAccess::USERS_ALL) {
            $users = ['type' => $type];
        } elseif ($type === EmployeeAccess::USERS_CUSTOM) {
            $ids = fn($list) => array_values(array_unique(array_filter(array_map('intval', is_array($list) ? $list : []))));
            $users = ['type' => $type, 'departments' => $ids($users['departments'] ?? []), 'userids' => $ids($users['userids'] ?? [])];
            if (!$users['departments'] && !$users['userids']) {
                throw new ApiException('请选择谁能用');
            }
        } else {
            throw new ApiException('工作范围参数错误');
        }
        return [
            'users' => $users,
            'mention' => !empty($value['mention']),
            'project' => !empty($value['project']),
            'task' => !empty($value['task']),
            'mode' => EmployeeMode::normalize($value['mode'] ?? null),
        ];
    }
}
