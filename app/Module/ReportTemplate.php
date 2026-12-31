<?php

namespace App\Module;

use App\Models\ProjectTask;
use App\Models\Report;
use App\Models\User;
use Carbon\Carbon;

/**
 * 工作汇报模板：按周期列出已完成、未完成的任务（周报另带下周计划）
 *
 * 写汇报页和 AI 主动消息的日报 / 周报草稿共用。
 */
class ReportTemplate
{
    /**
     * @param string $type daily、weekly
     * @param int $offset 往前几个周期（0 为当天 / 本周）
     * @param Carbon|null $date 以哪天为准，默认现在
     * @param bool $existing 该周期已提交过时直接返回已提交的那份
     * @return array{time: string, sign: string, title: string, content: string, id?: int}
     */
    public static function build(User $user, string $type, int $offset = 0, ?Carbon $date = null, bool $existing = false): array
    {
        return self::compose($user, $type, $offset, $date, $existing)['data'];
    }

    /**
     * 本周期的草稿（AI 主动消息用）：模板加任务清单，本周期已提交过时为 null
     *
     * @return array{data: array, done: array, unfinished: array}|null done、unfinished 为 {project, task, overdue}
     */
    public static function draft(User $user, string $type): ?array
    {
        $result = self::compose($user, $type);
        return isset($result['data']['id']) ? null : $result;
    }

    private static function compose(User $user, string $type, int $offset = 0, ?Carbon $date = null, bool $existing = false): array
    {
        $offset = abs($offset);
        $now_dt = $date ? $date->copy() : Carbon::now();

        // 获取开始时间
        if ($type === Report::DAILY) {
            $start_time = $now_dt->copy()->startOfDay();
            if ($offset > 0) {
                // 将当前时间调整为偏移量当天结束
                $now_dt->subDays($offset)->endOfDay();
                // 开始时间偏移量计算
                $start_time->subDays($offset);
            }
            $end_time = Carbon::instance($start_time)->endOfDay();
        } else {
            $start_time = $now_dt->copy();
            if ($offset > 0) {
                // 将当前时间调整为偏移量当周结束
                $now_dt->subWeeks($offset)->endOfDay();
                // 开始时间偏移量计算
                $start_time->subWeeks($offset);
            }
            $start_time->startOfWeek();
            $end_time = Carbon::instance($start_time)->endOfWeek();
        }
        // 周报时预计算下一周期时间范围（下周）
        $next_start_time = null;
        $next_end_time = null;
        if ($type === Report::WEEKLY) {
            $next_start_time = Carbon::instance($start_time)->copy()->addWeek();
            $next_end_time = Carbon::instance($end_time)->copy()->addWeek();
        }

        // 生成唯一标识
        $sign = Report::generateSign($type, 0, Carbon::instance($start_time), $user);
        $one = Report::whereUserid($user->userid)->whereSign($sign)->whereType($type)->first();

        // 如果已经提交了相关汇报
        if ($one && $existing) {
            return [
                'data' => [
                    "id" => $one->id,
                    "sign" => $one->sign,
                    "title" => $one->title,
                    "content" => $one->content,
                ],
                'done' => [],
                'unfinished' => [],
            ];
        }

        // 表格头部
        $labels = [
            Doo::translate('项目', $user->lang),
            Doo::translate('任务', $user->lang),
            Doo::translate('负责人', $user->lang),
            Doo::translate('备注', $user->lang),
        ];

        // 已完成的任务
        $completeDatas = [];
        $done = [];
        $complete_task = ProjectTask::query()
            ->whereNotNull("complete_at")
            ->whereBetween("complete_at", [$start_time->toDateTimeString(), $end_time->toDateTimeString()])
            ->whereHas("taskUser", function ($query) use ($user) {
                $query->where("userid", $user->userid);
            })
            ->orderByDesc("id")
            ->get();
        if ($complete_task->isNotEmpty()) {
            foreach ($complete_task as $task) {
                // 排除取消态任务：不将已取消任务计入“已完成工作”
                if (ProjectTask::isCanceledFlowName($task->flow_item_name)) {
                    continue;
                }
                $complete_at = Carbon::parse($task->complete_at);
                $remark = $type == Report::WEEKLY ? ('<div style="text-align:center">[' . Doo::translate('周' . ['日', '一', '二', '三', '四', '五', '六'][$complete_at->dayOfWeek], $user->lang) . ']</div>') : '&nbsp;';
                $done[] = ['project' => $task->project->name, 'task' => $task->name, 'overdue' => false];
                $completeDatas[] = [
                    $task->project->name,
                    $task->name,
                    $task->taskUser->where("owner", 1)->map(function ($item) {
                        return User::userid2nickname($item->userid);
                    })->implode(", "),
                    $remark,
                ];
            }
        }

        // 未完成的任务
        $unfinishedDatas = [];
        $unfinished = [];
        $unfinished_task = ProjectTask::buildUnfinishedTaskQuery($user->userid, $start_time, $end_time, true)->get();
        if ($unfinished_task->isNotEmpty()) {
            foreach ($unfinished_task as $task) {
                $end_at = empty($task->end_at) ? null : Carbon::parse($task->end_at);
                $overdue = $end_at && $end_at->lt($now_dt);
                $remark = $overdue ? '<div style="color:#ff0000;text-align:center">[' . Doo::translate('超期', $user->lang) . ']</div>' : '&nbsp;';
                $unfinished[] = ['project' => $task->project->name, 'task' => $task->name, 'overdue' => $overdue];
                $unfinishedDatas[] = [
                    $task->project->name,
                    $task->name,
                    $task->taskUser->where("owner", 1)->map(function ($item) {
                        return User::userid2nickname($item->userid);
                    })->implode(", "),
                    $remark,
                ];
            }
        }

        // 生成标题
        if ($type === Report::WEEKLY) {
            $title = $user->nickname . "的周报[" . $start_time->format("m/d") . "-" . $end_time->format("m/d") . "]";
            $title .= "[" . $start_time->month . "月第" . $start_time->weekOfMonth . "周]";
            $unfinishedTitle = '本周未完成的工作';
        } else {
            $title = $user->nickname . "的日报[" . $start_time->format("Y/m/d") . "]";
            $unfinishedTitle = '今日未完成的工作';
        }
        $title = Doo::translate($title, $user->lang);

        // 生成内容
        $contents = [];
        $contents[] = '<h2>' . Doo::translate('已完成工作', $user->lang) . '</h2>';
        $contents[] = view('report', [
            'labels' => $labels,
            'datas' => $completeDatas,
        ])->render();

        $contents[] = '<p>&nbsp;</p>';
        $contents[] = '<h2>' . Doo::translate($unfinishedTitle, $user->lang) . '</h2>';
        $contents[] = view('report', [
            'labels' => $labels,
            'datas' => $unfinishedDatas,
        ])->render();

        if ($type === Report::WEEKLY) {
            // 下周拟定计划：基于下周时间范围预生成候选任务
            $nextPlanDatas = [];
            if ($next_start_time && $next_end_time) {
                $next_tasks = ProjectTask::buildUnfinishedTaskQuery($user->userid, $next_start_time, $next_end_time, false)->get();
                if ($next_tasks->isNotEmpty()) {
                    foreach ($next_tasks as $task) {
                        $planTime = '-';
                        if ($task->start_at || $task->end_at) {
                            $startText = $task->start_at ? Carbon::parse($task->start_at)->format('Y-m-d H:i') : '';
                            $endText = $task->end_at ? Carbon::parse($task->end_at)->format('Y-m-d H:i') : '';
                            $planTime = trim($startText . ($endText ? (' ~ ' . $endText) : ''));
                        }
                        $nextPlanDatas[] = [
                            '[' . $task->project->name . '] ' . $task->name,
                            $planTime,
                            $task->taskUser->where("owner", 1)->map(function ($item) {
                                return User::userid2nickname($item->userid);
                            })->implode(", "),
                        ];
                    }
                }
            }
            $contents[] = '<p>&nbsp;</p>';
            $contents[] = "<h2>" . Doo::translate("下周拟定计划", $user->lang) . "[" . $next_start_time->format("m/d") . "-" . $next_end_time->format("m/d") . "]</h2>";
            $contents[] = view('report', [
                'labels' => [
                    Doo::translate('计划描述', $user->lang),
                    Doo::translate('计划时间', $user->lang),
                    Doo::translate('负责人', $user->lang),
                ],
                'datas' => $nextPlanDatas,
            ])->render();
        }

        $data = [
            "time" => $start_time->toDateTimeString(),
            "sign" => $sign,
            "title" => $title,
            "content" => implode("", $contents),
        ];

        if ($one) {
            $data['id'] = $one->id;
        }
        return ['data' => $data, 'done' => $done, 'unfinished' => $unfinished];
    }
}
