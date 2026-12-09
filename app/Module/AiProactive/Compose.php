<?php

namespace App\Module\AiProactive;

use App\Models\Report;
use App\Models\User;
use App\Models\WebSocketDialogMsg;
use App\Module\Base;
use App\Module\Doo;
use App\Module\LongText;

/**
 * 主动消息的正文：AI 不可用时的固定模板、汇报草稿卡、要点
 */
class Compose
{
    private const HEADLINE_MAX = 80;

    /**
     * 晨间简报的固定模板：先一句最该先做的，再分组列出（关注的已经排在各组前面）；周一提醒设本周目标
     */
    public static function briefFallback(array $facts, string $lang): string
    {
        $t = fn(string $text, ...$values) => self::fill(Doo::translate($text, $lang), $values);
        $counts = $facts['counts'];
        $goals = $t('新的一周开始了，定一下本周目标吧。');
        $first = match (true) {
            $counts['overdue'] > 0 => $t('先处理(*)个已逾期的任务。', $counts['overdue']),
            $counts['tasks'] > 0 => $t('今天有(*)个任务到期，先把它们排上。', $counts['tasks']),
            $counts['mentions'] > 0 => $t('有(*)条 @你 的消息还没看，先回复它们。', $counts['mentions']),
            $counts['todos'] > 0 => $t('有(*)条待办没完成。', $counts['todos']),
            default => $goals,
        };
        $lines = ['**' . $first . '**'];
        if ($facts['tasks']) {
            $lines[] = '';
            $lines[] = '#### ' . $t('今天到期 / 已逾期的任务（(*)）', $counts['tasks']);
            foreach ($facts['tasks'] as $task) {
                $due = $task['overdue'] ? $t('已逾期，截止 (*)', $task['end_at']) : $t('截止 (*)', $task['end_at']);
                $lines[] = '- ' . self::plain($task['project'] ? "{$task['project']} · {$task['name']}" : $task['name']) . "（{$due}）";
            }
        }
        if ($facts['mentions']) {
            $lines[] = '';
            $lines[] = '#### ' . $t('@你 还没看的消息（(*)）', $counts['mentions']);
            foreach ($facts['mentions'] as $item) {
                $lines[] = '- ' . self::plain("{$item['dialog']} · {$item['from']}：{$item['text']}");
            }
        }
        if ($facts['todos']) {
            $lines[] = '';
            $lines[] = '#### ' . $t('没完成的待办（(*)）', $counts['todos']);
            foreach ($facts['todos'] as $item) {
                $lines[] = '- ' . self::plain("{$item['dialog']} · {$item['from']}：{$item['text']}");
            }
        }
        if ($facts['focus']['set_goals'] && $first !== $goals) {
            $lines[] = '';
            $lines[] = $goals;
        }
        if ($facts['held']) {
            $lines[] = '';
            $lines[] = '> ' . $t('上次简报后有(*)条主动消息因超过每天(*)条的上限没有发：(*)', count($facts['held']), Dispatcher::MESSAGE_LIMIT, self::plain(implode('、', $facts['held'])));
        }
        return implode("\n", $lines);
    }

    /**
     * 跟进卡：每个任务一张；remind 是「提醒 TA」的默认文字（@负责人 开头，发前可改）
     */
    public static function followupCards(array $facts, string $lang): array
    {
        $t = fn(string $text, ...$values) => self::fill(Doo::translate($text, $lang), $values);
        return array_map(function (array $task) use ($t) {
            $mentions = implode(' ', array_map(fn($owner) => '@' . $owner['nickname'], $task['owners']));
            $remind = $task['overdue']
                ? $t('「(*)」已经逾期了，进展怎么样？有需要帮忙的地方吗？', $task['name'])
                : $t('「(*)」将在 (*) 到期，进展怎么样？有需要帮忙的地方吗？', $task['name'], $task['end_at']);
            $due = $task['overdue'] ? $t('已逾期，截止 (*)', $task['end_at']) : $t('截止 (*)', $task['end_at']);
            return [
                'type' => 'card',
                'id' => 'followup-' . $task['id'],
                'card' => 'followup',
                'title' => '',
                'fallback' => '**' . self::plain($task['name']) . "**\n" . $due,
                'data' => [
                    'task_id' => $task['id'],
                    'name' => $task['name'],
                    'project' => $task['project'],
                    'start_at' => $task['start_at'],
                    'end_at' => $task['end_at'],
                    'overdue' => $task['overdue'],
                    'owners' => $task['owners'],
                    'last_active' => $task['last_active'],
                    'remind' => trim($mentions . ' ' . $remind),
                ],
            ];
        }, $facts['tasks']);
    }

    /**
     * 汇报草稿的固定说明
     */
    public static function reportFallback(array $facts, string $lang): string
    {
        $text = $facts['type'] === Report::WEEKLY
            ? '已按模板起草本周的周报：完成(*)项，未完成(*)项。确认后可以直接提交。'
            : '已按模板起草今天的日报：完成(*)项，未完成(*)项。确认后可以直接提交。';
        return self::fill(Doo::translate($text, $lang), [count($facts['done']), count($facts['unfinished'])]);
    }

    /**
     * 汇报草稿卡：内容 = AI 写的总结 + 模板；接收人沿用上一次；fallback 给还没有这张卡的客户端
     */
    public static function reportCard(array $facts, string $summary, string $lang): array
    {
        $intro = '';
        foreach (preg_split('/\n{2,}/', trim($summary)) as $paragraph) {
            $paragraph = trim($paragraph);
            if ($paragraph !== '') {
                $intro .= '<p>' . nl2br(htmlspecialchars($paragraph, ENT_QUOTES)) . '</p>';
            }
        }
        $nicknames = User::nicknameMap($facts['receivers']);
        $counts = self::fill(Doo::translate('完成(*)项，未完成(*)项', $lang), [count($facts['done']), count($facts['unfinished'])]);
        return [
            'type' => 'card',
            'id' => 'report',
            'card' => 'report_draft',
            'title' => '',
            'fallback' => '**' . self::plain($facts['title']) . "**\n" . $counts,
            'data' => [
                'type' => $facts['type'],
                'sign' => $facts['sign'],
                'title' => $facts['title'],
                'content' => $intro . $facts['content'],
                'receivers' => array_values(array_filter(array_map(
                    fn($userid) => isset($nicknames[$userid]) ? ['userid' => $userid, 'nickname' => (string)$nicknames[$userid]] : null,
                    $facts['receivers']
                ))),
                'counts' => ['done' => count($facts['done']), 'unfinished' => count($facts['unfinished'])],
            ],
        ];
    }

    /**
     * 要点：正文第一行非空文字（去掉 Markdown 记号）
     */
    public static function headline(string $markdown): string
    {
        $markdown = preg_replace('/:::\s*reasoning[\s\S]*?:::/u', '', $markdown) ?? $markdown;
        $inFence = false;
        foreach (preg_split('/\r\n|\r|\n/', $markdown) as $line) {
            $trimmed = trim($line);
            if (preg_match('/^(`{3,}|~{3,})/', $trimmed)) {
                $inFence = !$inFence;
                continue;
            }
            if (
                $inFence
                || $trimmed === ''
                || str_starts_with($trimmed, ':::')
                || preg_match('/^([-*_]\s*){3,}$/', $trimmed)
                || preg_match('/^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/', $trimmed)
            ) {
                continue;
            }
            $plain = self::stripMarkdownLine($trimmed);
            if ($plain !== '') {
                return mb_strlen($plain) > self::HEADLINE_MAX ? mb_substr($plain, 0, self::HEADLINE_MAX) . '…' : $plain;
            }
        }
        return '';
    }

    /**
     * 展示要点：对历史记录兜底清理 Markdown；未降级且原要点含 Markdown（可能因 URL 挤占提前截断）时，从原消息重新提取
     */
    public static function resolveHeadline(string $stored, ?WebSocketDialogMsg $msg = null, bool $degraded = false): string
    {
        $clean = self::headline($stored);
        if (!$degraded && $clean !== $stored && $msg) {
            $raw = Base::json2array($msg->getRawOriginal('msg') ?? ($msg->getAttributes()['msg'] ?? null));
            $body = $msg->type === 'longtext'
                ? LongText::read($raw)
                : (string)($raw['text'] ?? '');
            if ($body !== '') {
                return self::headline($body);
            }
        }
        return $clean;
    }

    /**
     * 剥离单行中的 Markdown 记号，仅保留纯文本
     */
    private static function stripMarkdownLine(string $line): string
    {
        $line = preg_replace('/<!--.*?-->/u', '', $line) ?? $line;
        $line = preg_replace('/^(>\s*|#+\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)+/u', '', $line) ?? $line;
        $line = preg_replace('/\s+#+$/u', '', $line) ?? $line;
        // 图片直接移除
        $line = preg_replace('/!\[(?:\\\\.|[^\[\]\\\\]|\[(?:\\\\.|[^\[\]\\\\])*\])*\]\((?:<[^>]*>|(?:[^()\s]|\([^()]*\))*)(?:\s+(?:"[^"]*"|\'[^\']*\'))?\)/u', '', $line) ?? $line;
        $line = preg_replace('/!\[(?:\\\\.|[^\[\]\\\\])*\]\[[^\]]*\]/u', '', $line) ?? $line;
        $line = preg_replace('/!\[(?:\\\\.|[^\[\]\\\\])*\]\([^\)\s]*…$/u', '', $line) ?? $line;
        // 链接只保留文字（含历史记录里被提前截断的残缺链接）
        $line = preg_replace('/\[((?:\\\\.|[^\[\]\\\\]|\[(?:\\\\.|[^\[\]\\\\])*\])*)\]\((?:<[^>]*>|(?:[^()\s]|\([^()]*\))*)(?:\s+(?:"[^"]*"|\'[^\']*\'))?\)/u', '$1', $line) ?? $line;
        $line = preg_replace('/\[((?:\\\\.|[^\[\]\\\\]|\[(?:\\\\.|[^\[\]\\\\])*\])*)\]\[[^\]]*\]/u', '$1', $line) ?? $line;
        $line = preg_replace('/\[((?:\\\\.|[^\[\]\\\\]|\[(?:\\\\.|[^\[\]\\\\])*\])*)\]\([^\)\s]*…$/u', '$1…', $line) ?? $line;
        $line = preg_replace('/<([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^>\s]+)>/u', '$1', $line) ?? $line;
        // HTML 标签
        $line = preg_replace('/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/u', '', $line) ?? $line;
        // 加粗、删除线、行内代码、斜体
        $line = str_replace(['***', '___', '**', '__', '~~', '`'], '', $line);
        $line = preg_replace('/(?<!\*)\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\*)/u', '$1', $line) ?? $line;
        $line = preg_replace('/(?<![\p{L}\p{N}_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\p{L}\p{N}_])/u', '$1', $line) ?? $line;
        // 反转义 Markdown 转义字符并规整空白
        $line = preg_replace('/\\\\([\\\\`*_{}\[\]()#+\-.!~|])/u', '$1', $line) ?? $line;
        return trim(preg_replace('/\s+/u', ' ', $line) ?? $line);
    }

    public static function fill(string $text, array $values): string
    {
        foreach ($values as $value) {
            $pos = strpos($text, '(*)');
            if ($pos === false) {
                break;
            }
            $text = substr_replace($text, (string)$value, $pos, 3);
        }
        return $text;
    }

    /**
     * 列表项里的文字：去掉换行和加粗、代码记号，其余会被当成 Markdown 的记号换成全角
     */
    public static function plain(string $text): string
    {
        $text = preg_replace(['/\s+/u', '/\*\*|__|`/'], [' ', ''], $text);
        return str_replace(['*', '_', '[', ']', '#'], ['＊', '＿', '［', '］', '＃'], $text);
    }
}
