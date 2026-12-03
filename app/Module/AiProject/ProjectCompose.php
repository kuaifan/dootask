<?php

namespace App\Module\AiProject;

use App\Module\AiProactive\Compose;
use App\Module\Doo;

/**
 * 项目职责的正文：AI 不可用时的周报模板、风险卡
 */
class ProjectCompose
{
    /**
     * 项目周报的固定模板
     */
    public static function weeklyFallback(array $facts, string $lang): string
    {
        $t = fn(string $text, ...$values) => Compose::fill(Doo::translate($text, $lang), $values);
        $counts = $facts['counts'];
        $lines = ['**' . $t('过去一周完成(*)个任务，新建(*)个；已逾期(*)个，接下来一周到期(*)个。', $counts['done'], $counts['created'], $counts['overdue'], $counts['upcoming']) . '**'];
        $groups = [
            'overdue' => $t('已逾期（(*)）', $counts['overdue']),
            'upcoming' => $t('接下来一周到期（(*)）', $counts['upcoming']),
            'done' => $t('过去一周完成（(*)）', $counts['done']),
        ];
        foreach ($groups as $key => $title) {
            if (!$facts[$key]) {
                continue;
            }
            $lines[] = '';
            $lines[] = '#### ' . $title;
            foreach ($facts[$key] as $task) {
                $owners = implode('、', array_column($task['owners'], 'nickname')) ?: $t('没有负责人');
                $when = $key === 'done' ? $task['complete_at'] : $task['end_at'];
                $lines[] = '- ' . Compose::plain($task['name']) . '（' . Compose::plain($owners) . ($when ? ' · ' . $when : '') . '）';
            }
        }
        if ($counts['unowned'] > 0) {
            $lines[] = '';
            $lines[] = '> ' . $t('还有(*)个任务没有负责人。', $counts['unowned']);
        }
        return implode("\n", $lines);
    }

    /**
     * 风险巡检的固定开头
     */
    public static function riskFallback(array $facts, string $lang): string
    {
        return Compose::fill(Doo::translate('发现(*)个需要注意的任务：', $lang), [count($facts['tasks'])]);
    }

    /**
     * 风险卡：每个任务一张；remind 是「提醒负责人」「问一句」的默认文字（@负责人 开头，发前可改）
     */
    public static function riskCards(array $facts, string $lang): array
    {
        $t = fn(string $text, ...$values) => Compose::fill(Doo::translate($text, $lang), $values);
        return array_map(function (array $task) use ($t) {
            $mentions = implode(' ', array_map(fn($owner) => '@' . $owner['nickname'], $task['owners']));
            [$label, $remind] = match ($task['kind']) {
                'overdue' => [$t('已逾期，截止 (*)', $task['end_at']), $t('「(*)」已经逾期了，进展怎么样？有需要帮忙的地方吗？', $task['name'])],
                'unowned' => [$t('还没有负责人'), ''],
                default => [$t('最近一次动静 (*)', $task['last_active']), $t('「(*)」有一阵子没有更新了，现在进展怎么样？', $task['name'])],
            };
            return [
                'type' => 'card',
                'id' => 'risk-' . $task['id'],
                'card' => 'project_risk',
                'title' => '',
                'fallback' => '**' . Compose::plain($task['name']) . "**\n" . $label,
                'data' => [
                    'task_id' => $task['id'],
                    'name' => $task['name'],
                    'kind' => $task['kind'],
                    'end_at' => $task['end_at'],
                    'owners' => $task['owners'],
                    'last_active' => $task['last_active'],
                    'remind' => $remind === '' ? '' : trim($mentions . ' ' . $remind),
                ],
            ];
        }, $facts['tasks']);
    }
}
