<?php

namespace App\Module\AiEmployee;

use App\Models\Project;
use App\Models\ProjectTask;
use App\Models\User;
use App\Models\UserDepartment;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogConfig;
use App\Models\WebSocketDialogMsg;
use App\Module\PromptPlaceholder;
use Carbon\Carbon;

/**
 * 一次运行的现场：在哪个会话、最近聊了什么、发起人是谁
 *
 * 技能、身份和管理员的补充说明由插件按员工配置组装，这里不重复。
 */
class EmployeePrompt
{
    private const HISTORY_COUNT = 15;
    private const HISTORY_LENGTH = 500;

    public static function build(WebSocketDialogMsg $msg, WebSocketDialog $dialog, User $bot): string
    {
        $group = $dialog->type === 'group';
        $lines = [
            "您是：{$bot->nickname}（ID: {$bot->userid}）",
            "当前对话ID(dialog_id)：{$dialog->id}",
            "当前系统时间(now)：" . Carbon::now()->toDateTimeString(),
        ];
        if ($group && $scene = self::scene($dialog)) {
            $lines[] = $scene;
        }
        $prompt = [implode("\n", $lines)];

        if ($group) {
            $history = self::history($msg, $dialog);
            if ($history) {
                $prompt[] = "最近的对话记录：\n{$history}";
            }
        } else {
            $custom = WebSocketDialogConfig::where([
                'dialog_id' => $dialog->id,
                'userid' => $msg->userid,
                'type' => 'ai_prompt',
            ])->value('value');
            if ($custom) {
                $prompt[] = "用户在本会话里设置的提示词：\n{$custom}";
            }
        }
        $prompt[] = PromptPlaceholder::buildOptionalPrompts($msg->userid, $dialog, false);
        return implode("\n----\n", array_filter($prompt));
    }

    private static function scene(WebSocketDialog $dialog): ?string
    {
        switch ($dialog->group_type) {
            case 'project':
                $project = Project::whereDialogId($dialog->id)->first();
                return $project ? "场景：项目群聊「{$project->name}」（project_id: {$project->id}）" : null;
            case 'task':
                $task = ProjectTask::whereDialogId($dialog->id)->first();
                return $task ? "场景：任务群聊「{$task->name}」（task_id: {$task->id}）" : null;
            case 'department':
                $department = UserDepartment::whereDialogId($dialog->id)->first();
                return $department ? "场景：部门群聊「{$department->name}」" : null;
            case 'all':
                return "场景：全体成员群聊";
        }
        return null;
    }

    private static function history(WebSocketDialogMsg $msg, WebSocketDialog $dialog): string
    {
        $query = WebSocketDialogMsg::with(['user'])
            ->whereDialogId($dialog->id)
            ->where('id', '<', $msg->id);
        if ($dialog->session_id > 0) {
            $query->where('session_id', $dialog->session_id);
        }
        $lines = [];
        foreach ($query->orderByDesc('id')->take(self::HISTORY_COUNT)->get()->reverse() as $item) {
            $content = $item->extractMessageContent(self::HISTORY_LENGTH);
            if (!$content) {
                continue;
            }
            // 用标签隔开每条消息，昵称转义，免得伪造边界
            $name = htmlspecialchars($item->user?->nickname ?? '未知用户', ENT_QUOTES, 'UTF-8');
            $lines[] = "<message userid=\"{$item->userid}\" nickname=\"{$name}\">\n{$content}\n</message>";
        }
        return implode("\n", $lines);
    }
}
