/**
 * App 原生发送弹窗（见 bridge.md「发送」）：网页文件页的「发送」、收到的汇报的「分享」在 App 竖屏时改开原生页 fileSend / reportShare
 * - targets 为原生的 u:ID / d:ID，message 为留言
 */
import {sendFile} from '@/file/operations'
import {shareReports} from '@/report/share'
import {invalidParams} from './dialog-session'

function sendTargets(targets: unknown) {
    const list = Array.isArray(targets) ? targets.map(String) : []
    if (list.length === 0) {
        invalidParams()
    }
    const pick = (prefix: string) => list.filter(item => item.startsWith(prefix)).map(item => Number(item.slice(prefix.length)))
    return {userids: pick('u:'), dialogids: pick('d:')}
}

export function sendHandlers() {
    return {
        'file.send': async ({fileId, targets, message}: {fileId?: unknown, targets?: unknown, message?: unknown}) =>
            ({msg: await sendFile(Number(fileId), sendTargets(targets), String(message ?? ''))}),
        // dialogId 为最后一个会话，原生关掉弹窗后打开它（同网页）
        'report.share': ({ids, targets, message}: {ids?: unknown, targets?: unknown, message?: unknown}) => {
            if (!Array.isArray(ids) || ids.length === 0) {
                invalidParams()
            }
            return shareReports(ids.map(Number), sendTargets(targets), String(message ?? ''))
        },
    }
}
