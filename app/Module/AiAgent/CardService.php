<?php

namespace App\Module\AiAgent;

use App\Exceptions\ApiException;
use App\Models\AiFollowupIgnore;
use App\Models\AiMemory;
use App\Models\AiMessage;
use App\Models\FileContent;
use App\Models\ProjectTask;
use App\Models\ProjectTaskUser;
use App\Models\ProjectUser;
use App\Models\Report;
use App\Models\WebSocketDialogMsg;
use App\Module\AiEmployee\AssistantChat;
use App\Module\AiProactive\Routines;
use App\Module\Base;
use App\Tasks\PushTask;
use Carbon\Carbon;

/**
 * 结果卡片（parts 中 type=card）的状态记录。
 *
 * 卡片按钮的确定性动作（建任务、完成任务等）由客户端直接调用对应业务接口，权限按点击者本人校验；
 * 这里只把动作结果写回卡片 state，刷新后与其他终端/群成员看到的状态一致。
 * 插件后续回调会整体覆盖 parts，由 mergeCardState() 保留已有 state。
 */
class CardService
{
    /**
     * 记录卡片动作
     * @param int $userid       操作人
     * @param int $messageId    助手消息ID（与 $dialogMsgId 二选一）
     * @param int $dialogMsgId  聊天机器人消息ID（仅发起人；项目职责的消息项目成员都能操作）
     * @param string $cardId
     * @param string $action    batch_create | report_submit | routine_create | followup_remind | followup_delay | followup_ignore | risk_remind | risk_delay | risk_claim | memory_forget | dismiss
     * @param array $params     batch_create: created=[{index, task_id}]；report_submit: report_id；routine_create: trigger_id；followup_remind、risk_remind: msg_id
     * @return array            更新后的卡片 part
     */
    public static function action(int $userid, int $messageId, int $dialogMsgId, string $cardId, string $action, array $params): array
    {
        if ($cardId === '') {
            throw new ApiException('参数错误');
        }
        if ($dialogMsgId > 0) {
            $msg = WebSocketDialogMsg::find($dialogMsgId);
            $data = $msg ? Base::json2array($msg->getRawOriginal('msg')) : [];
            $ai = $data['ai'] ?? null;
            if (!is_array($ai)) {
                throw new ApiException('消息不存在');
            }
            $projectId = intval($ai['project_id'] ?? 0);
            if ($projectId > 0) {
                if (!ProjectUser::whereProjectId($projectId)->whereUserid($userid)->exists()) {
                    throw new ApiException('仅项目成员可以操作');
                }
            } elseif (intval($ai['initiator'] ?? 0) !== $userid) {
                throw new ApiException('仅发起人可以操作');
            }
            [$parts, $card] = self::applyAction($ai['parts'] ?? [], $userid, $cardId, $action, $params);
            $data['ai']['parts'] = $parts;
            $msg->updateInstance(['msg' => $data]);
            $msg->save();
            AgentService::pushBotMsg($msg, $data);
            AssistantChat::pushMessage($msg, $userid);
            return $card;
        }

        $message = AiMessage::whereId($messageId)->whereUserid($userid)->whereRole('assistant')->first();
        if (!$message) {
            throw new ApiException('消息不存在');
        }
        [$parts, $card] = self::applyAction($message->partsArray(), $userid, $cardId, $action, $params);
        $message->updateInstance(['parts' => $parts]);
        $message->save();
        PushTask::push([
            'userid' => $message->userid,
            'msg' => [
                'type' => 'aiAssistant',
                'action' => 'message',
                'data' => $message->toClient(),
            ],
        ], false);
        return $card;
    }

    private static function applyAction(array $parts, int $userid, string $cardId, string $action, array $params): array
    {
        foreach ($parts as $index => $part) {
            if (($part['type'] ?? '') !== 'card' || (string)($part['id'] ?? '') !== $cardId) {
                continue;
            }
            if (!empty($part['state']['status'])) {
                throw new ApiException('卡片已处理');
            }
            $state = match ($action) {
                'batch_create' => self::batchCreated($part, $params),
                'report_submit' => self::reportSubmitted($part, $userid, $params),
                'routine_create' => self::routineCreated($part, $userid, $params),
                'followup_remind' => self::reminded(self::cardTask($part, 'followup'), $userid, $params),
                'followup_delay' => self::delayed($part, self::cardTask($part, 'followup')),
                'followup_ignore' => self::followupIgnored($part, $userid),
                'risk_remind' => self::reminded(self::cardTask($part, 'project_risk', ['overdue', 'idle']), $userid, $params),
                'risk_delay' => self::delayed($part, self::cardTask($part, 'project_risk', ['overdue'])),
                'risk_claim' => self::claimed(self::cardTask($part, 'project_risk', ['unowned']), $userid),
                'memory_forget' => self::forgotten($part, $userid),
                'file_apply' => self::fileApplied($part, $params),
                'file_rollback' => self::fileRolledBack($part, $params),
                'dismiss' => ['status' => 'dismissed'],
                default => throw new ApiException('参数错误'),
            };
            $state['by'] = $userid;
            $state['at'] = Carbon::now()->toDateTimeString();
            $parts[$index]['state'] = $state;
            return [$parts, $parts[$index]];
        }
        throw new ApiException('卡片不存在');
    }

    /**
     * 批量预览卡：客户端逐条调用建任务接口后回报结果，这里核对任务确实存在且属于卡片的项目
     */
    private static function batchCreated(array $part, array $params): array
    {
        if (($part['card'] ?? '') !== 'batch_preview') {
            throw new ApiException('参数错误');
        }
        $projectId = intval($part['data']['project_id'] ?? 0);
        $count = count($part['data']['items'] ?? []);
        $created = [];
        foreach (is_array($params['created'] ?? null) ? $params['created'] : [] as $item) {
            $index = intval($item['index'] ?? -1);
            $taskId = intval($item['task_id'] ?? 0);
            if ($index < 0 || $index >= $count || $taskId <= 0 || isset($created[$index])) {
                continue;
            }
            $created[$index] = $taskId;
        }
        if (empty($created)) {
            throw new ApiException('参数错误');
        }
        $valid = ProjectTask::whereIn('id', array_values($created))->whereProjectId($projectId)->pluck('id')->all();
        $list = [];
        foreach ($created as $index => $taskId) {
            if (in_array($taskId, $valid)) {
                $list[] = ['index' => $index, 'task_id' => $taskId];
            }
        }
        if (empty($list)) {
            throw new ApiException('任务不存在');
        }
        return ['status' => 'created', 'created' => $list];
    }

    /**
     * 汇报草稿卡：客户端提交汇报后回报，核对汇报是点击者本人的、类型一致
     */
    private static function reportSubmitted(array $part, int $userid, array $params): array
    {
        if (($part['card'] ?? '') !== 'report_draft') {
            throw new ApiException('参数错误');
        }
        $report = Report::whereId(intval($params['report_id'] ?? 0))->whereUserid($userid)->first();
        if (!$report || $report->type !== ($part['data']['type'] ?? '')) {
            throw new ApiException('汇报不存在');
        }
        return ['status' => 'submitted', 'report_id' => $report->id];
    }

    /**
     * 职责创建卡：客户端建好自定义项后回报，核对是点击者本人的
     */
    private static function routineCreated(array $part, int $userid, array $params): array
    {
        if (($part['card'] ?? '') !== 'routine_proposal') {
            throw new ApiException('参数错误');
        }
        $trigger = Routines::ownCustom($userid, intval($params['trigger_id'] ?? 0));
        return ['status' => 'created', 'trigger_id' => $trigger->id];
    }

    /**
     * 「已记住」卡的「删除」：客户端调删除记忆接口后回报，核对这条记忆确实没了
     */
    private static function forgotten(array $part, int $userid): array
    {
        if (($part['card'] ?? '') !== 'memory_saved') {
            throw new ApiException('参数错误');
        }
        if (AiMemory::whereUserid($userid)->whereId(intval($part['data']['id'] ?? 0))->exists()) {
            throw new ApiException('记忆还在，删除后再试');
        }
        return ['status' => 'forgotten'];
    }

    /**
     * 文件差异预览卡「应用修改」：客户端调 file/ai/patch 落盘（或写入编辑器草稿）后回报
     */
    private static function fileApplied(array $part, array $params): array
    {
        $fileId = intval($part['data']['file_id'] ?? 0);
        if (($part['card'] ?? '') !== 'file_diff_preview' || $fileId <= 0) {
            throw new ApiException('参数错误');
        }
        $mode = (string) ($params['applied_mode'] ?? 'save');
        if ($mode === 'draft') {
            return ['status' => 'applied', 'applied_mode' => 'draft'];
        }
        $versionId = intval($params['version_id'] ?? 0);
        if ($versionId <= 0 || !FileContent::whereFid($fileId)->whereId($versionId)->exists()) {
            throw new ApiException('文件版本不存在');
        }
        return ['status' => 'applied', 'version_id' => $versionId];
    }

    /**
     * 文件已更新卡「撤销修改」：客户端调 file/ai/rollback 还原后回报
     */
    private static function fileRolledBack(array $part, array $params): array
    {
        $fileId = intval($part['data']['file_id'] ?? 0);
        if (($part['card'] ?? '') !== 'file_updated' || $fileId <= 0) {
            throw new ApiException('参数错误');
        }
        $versionId = intval($params['version_id'] ?? 0);
        if ($versionId <= 0 || !FileContent::whereFid($fileId)->whereId($versionId)->exists()) {
            throw new ApiException('文件版本不存在');
        }
        return ['status' => 'rolled_back', 'version_id' => $versionId];
    }

    /**
     * 跟进卡「提醒 TA」、风险卡「提醒负责人」「问一句」：客户端以点击者的名义在任务讨论区发出消息后回报，核对消息是本人发在这个任务讨论区的
     */
    private static function reminded(ProjectTask $task, int $userid, array $params): array
    {
        $msg = WebSocketDialogMsg::whereId(intval($params['msg_id'] ?? 0))->whereUserid($userid)->first();
        if (!$msg || !$task->dialog_id || $msg->dialog_id !== $task->dialog_id) {
            throw new ApiException('消息不存在');
        }
        return ['status' => 'reminded', 'msg_id' => $msg->id];
    }

    /**
     * 「延期一天」：客户端调改任务接口后回报，核对截止时间确实比卡片上的晚
     */
    private static function delayed(array $part, ProjectTask $task): array
    {
        // 卡片上的截止只到分钟，按分钟比，避免秒数让没改过的任务也算延期
        $endAt = $task->end_at ? Carbon::parse($task->end_at)->startOfMinute() : null;
        if (!$endAt || !$endAt->gt(Carbon::parse((string)($part['data']['end_at'] ?? '')))) {
            throw new ApiException('任务时间没有变化');
        }
        return ['status' => 'delayed', 'end_at' => $endAt->format('Y-m-d H:i')];
    }

    /**
     * 跟进卡「不用管」：这个任务之后不再跟进
     */
    private static function followupIgnored(array $part, int $userid): array
    {
        $taskId = intval($part['data']['task_id'] ?? 0);
        if (($part['card'] ?? '') !== 'followup' || $taskId <= 0) {
            throw new ApiException('参数错误');
        }
        AiFollowupIgnore::updateInsert(['userid' => $userid, 'task_id' => $taskId]);
        return ['status' => 'ignored'];
    }

    /**
     * 风险卡「指派给我」：客户端调改任务接口后回报，核对点击者已是负责人
     */
    private static function claimed(ProjectTask $task, int $userid): array
    {
        if (!ProjectTaskUser::whereTaskId($task->id)->whereUserid($userid)->whereOwner(1)->exists()) {
            throw new ApiException('还不是任务负责人');
        }
        return ['status' => 'claimed'];
    }

    /**
     * 卡片对应的任务；kinds 限定风险卡的种类（每种只有对应的按钮）
     */
    private static function cardTask(array $part, string $card, array $kinds = []): ProjectTask
    {
        if (($part['card'] ?? '') !== $card || ($kinds && !in_array($part['data']['kind'] ?? '', $kinds, true))) {
            throw new ApiException('参数错误');
        }
        $task = ProjectTask::find(intval($part['data']['task_id'] ?? 0));
        if (!$task) {
            throw new ApiException('任务不存在');
        }
        return $task;
    }

    /**
     * 插件回调整体覆盖 parts 时，保留已有卡片的 state
     */
    public static function mergeCardState(array $oldParts, array $newParts): array
    {
        $states = [];
        foreach ($oldParts as $part) {
            if (($part['type'] ?? '') === 'card' && !empty($part['state']) && isset($part['id'])) {
                $states[(string)$part['id']] = $part['state'];
            }
        }
        if (empty($states)) {
            return $newParts;
        }
        foreach ($newParts as &$part) {
            if (($part['type'] ?? '') === 'card' && isset($part['id'], $states[(string)$part['id']])) {
                $part['state'] = $states[(string)$part['id']];
            }
        }
        unset($part);
        return $newParts;
    }
}
