<?php

namespace App\Module\AiMemory;

use App\Exceptions\ApiException;
use App\Models\AiFocus;
use App\Models\Project;
use App\Models\User;
use Carbon\Carbon;

/**
 * 用户的关注：重点项目、重点的人、本周目标
 * - 晨间简报、跟进优先排关注的；私聊时告诉 AI
 * - 本周目标只在设定那周有效（周一起算），到下周一自然清空
 */
class Focus
{
    public const PROJECT_LIMIT = 10;
    public const USER_LIMIT = 20;
    public const GOAL_LIMIT = 5;
    public const GOAL_MAX = 100;

    /**
     * 关注设置页：已选的（带名称）+ 可选的项目（我参与的、没归档的）
     *
     * @return array{projects: array, users: array, goals: string[], options: array{projects: array}, limits: array}
     */
    public static function state(int $userid, Carbon $now): array
    {
        $focus = self::resolve($userid, $now);
        $options = Project::authData($userid)
            ->whereNull('projects.archived_at')
            ->orderByDesc('project_users.top_at')
            ->orderBy('project_users.sort')
            ->orderByDesc('projects.id')
            ->get(['projects.id', 'projects.name'])
            ->map(fn(Project $project) => ['id' => intval($project->id), 'name' => (string)$project->name])
            ->all();
        return [
            ...$focus,
            'options' => ['projects' => $options],
            'limits' => [
                'projects' => self::PROJECT_LIMIT,
                'users' => self::USER_LIMIT,
                'goals' => self::GOAL_LIMIT,
                'goal_max' => self::GOAL_MAX,
            ],
        ];
    }

    /**
     * 保存；项目只收我参与的，人只收在职的真人，目标记到本周一
     */
    public static function save(int $userid, array $projects, array $users, array $goals, Carbon $now): void
    {
        $projects = array_values(array_unique(array_filter(array_map('intval', $projects))));
        $users = array_values(array_unique(array_filter(array_map('intval', $users), fn($id) => $id > 0 && $id !== $userid)));
        $goals = array_values(array_filter(array_map(fn($goal) => trim(preg_replace('/\s+/u', ' ', (string)$goal)), $goals), fn($goal) => $goal !== ''));
        if (count($projects) > self::PROJECT_LIMIT) {
            throw new ApiException('重点项目最多' . self::PROJECT_LIMIT . '个');
        }
        if (count($users) > self::USER_LIMIT) {
            throw new ApiException('重点的人最多' . self::USER_LIMIT . '个');
        }
        if (count($goals) > self::GOAL_LIMIT) {
            throw new ApiException('本周目标最多' . self::GOAL_LIMIT . '条');
        }
        foreach ($goals as $goal) {
            if (mb_strlen($goal) > self::GOAL_MAX) {
                throw new ApiException('每条目标不能超过' . self::GOAL_MAX . '个字');
            }
        }
        $projects = Project::authData($userid)->whereIn('projects.id', $projects)->pluck('projects.id')->map('intval')->all();
        $users = User::whereIn('userid', $users)->whereBot(0)->whereNull('disable_at')->pluck('userid')->map('intval')->all();

        $focus = AiFocus::whereUserid($userid)->first() ?: AiFocus::createInstance(['userid' => $userid]);
        $focus->updateInstance([
            'projects' => $projects,
            'users' => $users,
            'goals' => $goals,
            'goals_week' => $goals ? self::monday($now)->toDateString() : $focus->goals_week,
        ]);
        $focus->save();
    }

    /**
     * 当前有效的关注（带名称）；本周目标不是本周设的就当没有
     *
     * @return array{projects: array<int, array{id: int, name: string}>, users: array<int, array{userid: int, nickname: string}>, goals: string[]}
     */
    public static function resolve(int $userid, Carbon $now): array
    {
        $focus = AiFocus::whereUserid($userid)->first();
        if (!$focus) {
            return ['projects' => [], 'users' => [], 'goals' => []];
        }
        $projectNames = Project::authData($userid)->whereIn('projects.id', $focus->projects)->pluck('projects.name', 'projects.id');
        $nicknames = User::whereIn('userid', $focus->users)->whereBot(0)->whereNull('disable_at')->pluck('nickname', 'userid');
        return [
            'projects' => array_values(array_filter(array_map(
                fn($id) => isset($projectNames[$id]) ? ['id' => $id, 'name' => (string)$projectNames[$id]] : null,
                $focus->projects
            ))),
            'users' => array_values(array_filter(array_map(
                fn($id) => isset($nicknames[$id]) ? ['userid' => $id, 'nickname' => (string)$nicknames[$id]] : null,
                $focus->users
            ))),
            'goals' => self::currentWeek($focus, $now) ? $focus->goals : [],
        ];
    }

    /**
     * 给 AI 的关注；什么都没设时为 null
     */
    public static function forPrompt(int $userid, Carbon $now): ?array
    {
        $focus = self::resolve($userid, $now);
        return $focus['projects'] || $focus['users'] || $focus['goals'] ? $focus : null;
    }

    /**
     * 周一提醒设新目标：上周设过、这周还没设
     */
    public static function needsGoals(?AiFocus $focus, Carbon $now): bool
    {
        if (!$focus || !$now->isMonday() || !$focus->goals || !$focus->goals_week) {
            return false;
        }
        return Carbon::parse($focus->goals_week)->isSameDay(self::monday($now)->subWeek());
    }

    private static function currentWeek(AiFocus $focus, Carbon $now): bool
    {
        return $focus->goals_week && Carbon::parse($focus->goals_week)->isSameDay(self::monday($now));
    }

    private static function monday(Carbon $now): Carbon
    {
        return $now->copy()->startOfWeek(Carbon::MONDAY);
    }
}
