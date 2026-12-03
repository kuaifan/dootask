<?php

namespace App\Module\AiEmployee;

use App\Models\AiAction;
use App\Models\AiConversation;
use App\Models\AiMessage;
use App\Models\WebSocketDialog;
use App\Models\WebSocketDialogMsg;
use App\Models\WebSocketDialogMsgRead;
use App\Models\WebSocketDialogSession;
use App\Module\Base;
use App\Module\LongText;
use Carbon\Carbon;

/**
 * 把一个 AI 会话（ai_conversations）原样搬成 AI 助手私聊里的一个分段
 *
 * 升级迁移旧浮窗历史、AI 搜索「继续问」共用。直接写库，不走 sendMsg：
 * 不触发员工回复、推送、未读、AI 起标题，不改会话列表的排序和隐藏状态；消息全部记为已读。
 */
class ConversationImport
{
    /** ai_messages.status → 员工回复 ai.status */
    private const STATUS = [
        AiMessage::STATUS_PENDING => 'running',
        AiMessage::STATUS_STREAMING => 'running',
        AiMessage::STATUS_WAITING => 'waiting_confirm',
        AiMessage::STATUS_DONE => 'done',
        AiMessage::STATUS_ERROR => 'error',
        AiMessage::STATUS_CANCELLED => 'cancelled',
    ];

    /**
     * @param AiConversation $conversation
     * @param WebSocketDialog $dialog 发起人和 AI 助手的私聊
     * @param int $botId AI 助手账号
     * @param array $options messages 只搬这些消息（默认全部）、images 是否带图片（默认带）、now 用当前时间（默认沿用原时间）
     * @return WebSocketDialogSession
     */
    public static function import(AiConversation $conversation, WebSocketDialog $dialog, int $botId, array $options = []): WebSocketDialogSession
    {
        $userid = intval($conversation->userid);
        $messages = $options['messages'] ?? AiMessage::whereConversationId($conversation->id)->orderBy('id')->get();
        $withImages = $options['images'] ?? true;
        $now = !empty($options['now']);

        $title = mb_substr(preg_replace('/\s+/', ' ', (string)$conversation->title), 0, 100);
        if ($title === '') {
            $first = $messages->firstWhere('role', 'user');
            // 取不到标题时留空，客户端显示「新会话」
            $title = mb_substr(preg_replace('/\s+/', ' ', $first ? $first->plainText() : ''), 0, 30);
        }
        $session = WebSocketDialogSession::createInstance([
            'dialog_id' => $dialog->id,
            'title' => $title,
            'last_at' => $now ? Carbon::now() : ($conversation->last_message_at ?: $conversation->updated_at),
        ]);
        if (!$now) {
            $session->created_at = $conversation->created_at;
        }
        $session->save();

        $askId = 0;
        foreach ($messages as $message) {
            $time = $now ? Carbon::now() : $message->created_at;
            $row = $message->role === 'user'
                ? self::userMsg($message, $withImages)
                : self::botMsg($message, $dialog->id, $userid, $askId);
            if ($row === null) {
                continue;
            }
            $msg = WebSocketDialogMsg::createInstance($row + [
                'dialog_id' => $dialog->id,
                'dialog_type' => $dialog->type,
                'session_id' => $session->id,
                'userid' => $message->role === 'user' ? $userid : $botId,
                'bot' => $message->role === 'user' ? 0 : 1,
                'link' => 0,
                'read' => 1,
                'send' => 1,
            ]);
            $msg->created_at = $time;
            $msg->updated_at = $now ? $time : $message->updated_at;
            $msg->generateKeyAndSave();
            WebSocketDialogMsgRead::createInstance([
                'dialog_id' => $dialog->id,
                'msg_id' => $msg->id,
                'userid' => $message->role === 'user' ? $botId : $userid,
                'read_at' => $time,
            ])->saveOrIgnore();
            if ($message->role === 'user') {
                $askId = $msg->id;
            } else {
                AiAction::whereMessageId($message->id)->update(['message_id' => 0, 'dialog_msg_id' => $msg->id]);
            }
        }
        return $session;
    }

    private static function userMsg(AiMessage $message, bool $withImages): ?array
    {
        $html = EmployeeReply::textHtml($message->plainText());
        $images = 0;
        if ($withImages) {
            foreach ($message->partsArray() as $part) {
                $path = (string)($part['path'] ?? '');
                if (($part['type'] ?? '') === 'image' && $path !== '') {
                    $size = is_file(public_path($path)) ? @getimagesize(public_path($path)) : false;
                    [$width, $height] = $size ? [$size[0], $size[1]] : ['auto', 'auto'];
                    $html .= "<p>[:IMAGE:browse:{$width}:{$height}:{$path}::]</p>";
                    $images++;
                }
            }
        }
        if ($html === '') {
            return null;
        }
        $data = ['text' => $html, 'type' => '', 'origin' => 'float'];
        $pageContext = $message->page_context ? Base::json2array($message->page_context) : null;
        if ($pageContext) {
            $data['page_context'] = $pageContext;
        }
        return [
            'type' => 'text',
            'mtype' => $images > 0 && trim(strip_tags($html)) === '' ? 'image' : 'text',
            'msg' => $data,
        ];
    }

    private static function botMsg(AiMessage $message, int $dialogId, int $userid, int $askId): array
    {
        $status = self::STATUS[$message->status] ?? 'error';
        if ($status === 'running' && !$message->run_id) {
            $status = 'error'; // 还没起运行就中断了
        }
        // 出错、停止只记在 ai.status / ai.error（存原文），客户端按各自语言显示，不写进正文
        $text = $message->plainText();
        $ai = [
            'run_id' => (string)$message->run_id,
            'initiator' => $userid,
            'ask' => $askId,
            'model' => (string)$message->model,
            'status' => $status,
            'parts' => $message->partsArray(),
            'error' => $status === 'error' ? ((string)$message->error ?: '回复中断，请重试') : '',
        ];
        if ($message->feedback) {
            $ai['feedback'] = $message->feedback;
            $ai['feedback_reason'] = (string)$message->feedback_reason;
        }
        $type = 'text';
        $data = ['type' => 'md', 'text' => in_array($status, ['running', 'waiting_confirm'], true) || $text === '' ? '...' : $text];
        if (LongText::exceeds($data['text']) && $long = LongText::store($dialogId, $data['text'], true)) {
            $type = 'longtext';
            $data = $long;
        }
        $data['ai'] = $ai;
        return ['type' => $type, 'mtype' => $type, 'msg' => $data];
    }
}
