/**
 * App 原生会话信息页与成员页（见 bridge.md「会话信息与成员」「机器人」）
 * - 按 dialogId 操作，不依赖会话页的 session；改设置的方法回 {info, msg}，info 为改完后的 dialog.info
 * - 权限与网页会话设置一致（dialog/manage/members、profile），原生只照着显示
 * - 头像、举报截图由原生以 base64 交来，网页上传（超时放宽到 60 秒）
 */
import {get, post} from '@/api/client'
import {leaveGroup} from '@/dialog/group'
import {addMembers, canAddMember, deputyIds, kickMember, loadMemberUsers, memberRole, setDeputy, sortMembers, transferOwner} from '@/dialog/manage/members'
import {editBot, loadAiPrompt, loadBotInfo, saveAiPrompt, saveGroup, webhookEventLabels, WEBHOOK_EVENTS, imageOf, type BotFields, type BotInfo} from '@/dialog/manage/profile'
import {useMessageStore} from '@/dialog/messages'
import {dialogUnread, isAiBotDialog, isAiEmployeeDialog, silenceDisabled} from '@/dialog/rules'
import {useDialogStore} from '@/dialog/store'
import type {Dialog, DialogMessage} from '@/dialog/types'
import {$L} from '@/i18n'
import {okrDetailsApp} from '@/microapp/config'
import {runCommand} from '@/shell/commands'
import {serverTimeToMs} from '@/system/server-time'
import {TASK_COLORS} from '@/task/colors'
import {uploadImage64} from '@/upload/image'
import {useUserBasicStore} from '@/user/basic'
import {appLanguage, useUserStore} from '@/user/store'
import {msgFileUrl, openFileWeb, openMicroAppFromNative, toNativeMember} from './data'
import {invalidParams, MSG_TYPES} from './dialog-session'
import {descText, msgContent, type Block, type Run} from './msg-body'
import {shellOpenRoute} from './shell'
import {cachedTags} from './user-profile'

/** 会话列表菜单里的颜色（同网页取前 6 个，第一个为默认无色） */
const COLOR_COUNT = 6

const AVATAR_CROP = {width: 512, height: 512, whcut: 'cover'} as const
const REPORT_CROP = {width: 2048, height: 2048, whcut: 'percentage'} as const

const me = () => useUserStore().userId

async function loadDialog(dialogId: unknown): Promise<Dialog> {
    const id = Number(dialogId)
    if (!(id > 0)) {
        invalidParams()
    }
    const dialogs = useDialogStore()
    return dialogs.find(id) ?? await dialogs.loadOne(id)
}

function current(dialogId: number): Dialog {
    const dialog = useDialogStore().find(dialogId)
    if (!dialog) {
        throw new Error($L('操作失败'))
    }
    return dialog
}

const isOwner = (dialog: Dialog) => dialog.owner_id === me()
const isManager = (dialog: Dialog) => memberRole(dialog, me()) !== 'member'

/** 单聊头像以对方的用户缓存为准（改了机器人头像也能及时反映） */
export function dialogAvatar(dialog: Dialog): string {
    if (dialog.type === 'group') {
        return dialog.avatar || ''
    }
    const peer = dialog.dialog_user?.userid ?? 0
    return (peer ? useUserBasicStore().users.get(peer)?.userimg : '') || String(dialog['userimg'] ?? '')
}

/** 机器人单聊里能改机器人资料：自己的机器人，或系统管理员改系统机器人（AI 员工在系统设置管理，不走此接口） */
function canEditBot(dialog: Dialog): boolean {
    if (dialog.type !== 'user' || !dialog.bot || isAiEmployeeDialog(dialog)) {
        return false
    }
    return dialog.bot === me() || (dialog.dialog_user?.userid === dialog.bot && useUserStore().isAdmin)
}

/** 项目群、任务群、OKR 群关联的对象（同网页会话标题下的入口） */
function linkedOf(dialog: Dialog): '' | 'project' | 'task' | 'okr' {
    if (dialog.type !== 'group') {
        return ''
    }
    if (dialog.group_type === 'project' || dialog.group_type === 'task') {
        return (dialog.group_info?.id ?? 0) > 0 ? dialog.group_type : ''
    }
    return dialog.group_type === 'okr' && (Number(dialog.link_id) || 0) > 0 ? 'okr' : ''
}

function dialogInfo(dialog: Dialog) {
    const userId = me()
    const isAdmin = useUserStore().isAdmin
    const group = dialog.type === 'group'
    const userGroup = dialog.group_type === 'user'
    const peer = group ? null : dialog.dialog_user ?? null
    const allAdmin = dialog.group_type === 'all' && isAdmin
    return {
        id: dialog.id,
        me: userId,
        type: dialog.type,
        groupType: dialog.group_type || '',
        name: dialog.name || '',
        avatar: dialogAvatar(dialog),
        peer: peer ? {userid: peer.userid, bot: !!dialog.bot, ai: isAiBotDialog(dialog), tags: dialog.bot ? [] : cachedTags(peer.userid)} : null,
        people: dialog.people || 0,
        ownerId: dialog.owner_id || 0,
        deputyIds: deputyIds(dialog),
        top: !!dialog.top_at,
        silence: !!dialog.silence,
        silenceLocked: silenceDisabled(dialog),
        unread: dialogUnread(dialog, true) > 0,
        mediaTypes: MSG_TYPES.filter(type => dialog[`has_${type}`]),
        linked: linkedOf(dialog),
        language: appLanguage(),
        color: dialog.color || '',
        colors: TASK_COLORS.slice(0, COLOR_COUNT).map(item => ({value: item.color, name: $L(item.name), primary: item.primary})),
        can: {
            // 头像群主、管理员可改；群名只有个人群可改（全员群为系统管理员），同接口
            avatar: group && (isManager(dialog) || allAdmin),
            rename: group && (userGroup ? isManager(dialog) : allAdmin),
            addMember: group && canAddMember(dialog, userId, isAdmin),
            manageDeputy: group && isOwner(dialog),
            transfer: group && isOwner(dialog) && userGroup,
            disband: group && isOwner(dialog) && userGroup,
            exit: group && !isOwner(dialog),
            report: group ? !isOwner(dialog) || userGroup : !dialog.bot,
            createGroup: !group,
            anon: !group && !dialog.bot && peer?.userid !== userId,
            editBot: canEditBot(dialog),
            editPrompt: isAiBotDialog(dialog),
        },
    }
}

/** 改完后的信息与服务端提示 */
async function changed(dialogId: unknown, change: (dialog: Dialog) => Promise<string | void>) {
    const dialog = await loadDialog(dialogId)
    const msg = await change(dialog)
    return {info: dialogInfo(current(dialog.id)), msg: msg ?? ''}
}

/** 块结构里的图片与第一个链接（含引用、思考过程、列表、表格里的） */
function walkBlocks(blocks: readonly Block[], onImage: (src: string, url: string) => void, onRun: (run: Run) => void): void {
    for (const block of blocks) {
        switch (block.t) {
            case 'img':
                if (block.url) {
                    onImage(block.src, block.url)
                }
                break
            case 'list':
                block.items.forEach(item => walkBlocks(item.blocks, onImage, onRun))
                break
            case 'table':
                block.rows.forEach(row => row.forEach(cell => cell.forEach(onRun)))
                break
            case 'quote':
            case 'reasoning':
                walkBlocks(block.blocks, onImage, onRun)
                break
            case 'p':
            case 'h':
                block.runs.forEach(onRun)
                break
        }
    }
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** 聊天内容页的一条：图片取原图，文件取文件信息，链接取第一个地址，其余只留摘要 */
function mediaItem(message: DialogMessage) {
    const {body} = msgContent(message, me())
    const images: {src: string, url: string}[] = []
    let href: string | undefined
    if (body.kind === 'image') {
        images.push({src: body.src, url: body.url})
    }
    if ('blocks' in body) {
        walkBlocks(body.blocks, (src, url) => images.push({src, url}), run => {
            href ??= run.href
        })
    }
    return {
        id: message.id,
        time: serverTimeToMs(message.created_at),
        text: oneLine(descText(message)),
        images,
        ...(message.type === 'file' ? {file: {name: String(message.msg?.name ?? ''), ext: String(message.msg?.ext ?? ''), size: Number(message.msg?.size) || 0}} : {}),
        ...(href ? {href} : {}),
    }
}

/** 系统机器人只能改头像、名称；own 为自己的机器人，才能改消息保留天数与 Webhook */
function botData(dialog: Dialog, info: BotInfo & {name?: string, avatar?: string}) {
    const labels = webhookEventLabels()
    return {
        userid: dialog.dialog_user?.userid ?? 0,
        name: info.name ?? dialog.name ?? '',
        avatar: info.avatar ?? dialogAvatar(dialog),
        systemName: info.system_name,
        own: dialog.bot === me(),
        clearDay: info.clear_day,
        webhookUrl: info.webhook_url,
        webhookEvents: info.webhook_events,
        events: WEBHOOK_EVENTS.map(value => ({value, label: labels[value]})),
    }
}

async function editableBot(dialogId: unknown): Promise<Dialog> {
    const dialog = await loadDialog(dialogId)
    if (!canEditBot(dialog)) {
        throw new Error($L('权限不足'))
    }
    return dialog
}

interface BotSaveParams {
    dialogId: unknown
    name?: unknown
    image64?: unknown
    clearDay?: unknown
    webhookUrl?: unknown
    webhookEvents?: unknown
}

async function botSave({dialogId, name, image64, clearDay, webhookUrl, webhookEvents}: BotSaveParams) {
    const dialog = await editableBot(dialogId)
    const botId = dialog.dialog_user!.userid
    const fields: BotFields = {}
    if (name !== undefined) {
        fields.name = String(name).trim()
    }
    if (image64) {
        fields.avatar = (await uploadImage64(String(image64), AVATAR_CROP)).path
    }
    if (dialog.bot === me()) {
        if (clearDay !== undefined) {
            fields.clear_day = Number(clearDay) || 0
        }
        if (webhookUrl !== undefined) {
            fields.webhook_url = String(webhookUrl)
        }
        if (Array.isArray(webhookEvents)) {
            fields.webhook_events = webhookEvents.filter((item): item is BotInfo['webhook_events'][number] => WEBHOOK_EVENTS.includes(item))
        }
    }
    const {bot, msg} = await editBot(dialog.id, botId, fields)
    return {bot: botData(dialog, bot), msg}
}

export function dialogInfoHandlers() {
    return {
        'dialog.info': async ({dialogId}: {dialogId: unknown}) => dialogInfo(await loadDialog(dialogId)),
        'dialog.setTop': ({dialogId}: {dialogId: unknown}) => changed(dialogId, dialog => useDialogStore().top(dialog.id)),
        'dialog.setSilence': ({dialogId, silence}: {dialogId: unknown, silence?: unknown}) => changed(dialogId, dialog => useDialogStore().silence(dialog.id, !!silence)),
        'dialog.setColor': ({dialogId, color}: {dialogId: unknown, color?: unknown}) => changed(dialogId, dialog => useDialogStore().color(dialog.id, String(color ?? ''))),
        // 已读、未读互换（同会话列表菜单）
        'dialog.markUnread': ({dialogId}: {dialogId: unknown}) => changed(dialogId, dialog => useDialogStore().mark(dialog.id, dialogUnread(dialog, true) > 0 ? 'read' : 'unread')),
        'dialog.hide': async ({dialogId}: {dialogId: unknown}) => {
            await useDialogStore().hide((await loadDialog(dialogId)).id)
            return true
        },
        // 聊天内容的一页；prevId 为更早一页的锚点，0 为到头
        'dialog.media': async ({dialogId, type, prevId}: {dialogId: unknown, type: unknown, prevId?: unknown}) => {
            const dialog = await loadDialog(dialogId)
            if (!MSG_TYPES.includes(type as typeof MSG_TYPES[number])) {
                invalidParams()
            }
            const {data} = await get<{list?: DialogMessage[]}>('dialog/msg/list', {dialog_id: dialog.id, msg_type: type, prev_id: Number(prevId) || 0, pagesize: 50})
            const list = Array.isArray(data.list) ? data.list : []
            return {list: list.map(mediaItem), prevId: Number(list.at(-1)?.prev_id) || 0, language: appLanguage()}
        },
        'dialog.openFile': ({id, name, size}: {id: unknown, name?: unknown, size?: unknown}) => {
            openFileWeb(`/single/file/msg/${Number(id)}`, String(name ?? ''), Number(size) || 0)
            return true
        },
        'dialog.fileUrl': ({id}: {id: unknown}) => ({url: msgFileUrl(Number(id))}),
        // 项目页与 OKR 微应用叠一层 H5，任务开原生任务页
        'dialog.openLinked': async ({dialogId}: {dialogId: unknown}) => {
            const dialog = await loadDialog(dialogId)
            switch (linkedOf(dialog)) {
                case 'project':
                    return {leave: shellOpenRoute({name: 'manage-project', params: {projectId: dialog.group_info!.id}})}
                case 'task':
                    runCommand('task.open', Number(dialog.group_info?.id))
                    return {leave: false}
                case 'okr':
                    await openMicroAppFromNative(okrDetailsApp(Number(dialog.link_id)))
                    return {leave: false}
                default:
                    throw new Error($L('操作失败'))
            }
        },
        // 取对方电话，服务端在会话里留一条提示；拨号由原生做
        'dialog.tel': async ({dialogId}: {dialogId: unknown}) => {
            const {data} = await post<{tel?: string, add?: DialogMessage}>('dialog/tel', {dialog_id: Number(dialogId)})
            if (data.add) {
                useMessageStore().save(data.add)
                useDialogStore().updateLastMsg(data.add)
            }
            return {tel: data.tel || ''}
        },
        'dialog.reportImage': async ({image64}: {image64: unknown}) => ({path: (await uploadImage64(String(image64 ?? ''), REPORT_CROP)).path}),
        'dialog.report': async ({dialogId, type, reason, paths}: {dialogId: unknown, type: unknown, reason?: unknown, paths?: unknown}) => {
            const imgs = (Array.isArray(paths) ? paths : []).map(path => ({path: String(path)}))
            await post('complaint/submit', {dialog_id: Number(dialogId), type, reason: String(reason ?? ''), imgs})
            return true
        },
        'dialog.sendAnon': async ({userid, text}: {userid: unknown, text: unknown}) => {
            const {msg} = await post('dialog/msg/sendanon', {userid: Number(userid), text: String(text ?? '')})
            return {msg}
        },
        // 会话内搜索（同网页只搜文本）
        'dialog.searchMsgs': async ({dialogId, key}: {dialogId: unknown, key: unknown}) => {
            const dialog = await loadDialog(dialogId)
            const {data} = await get<(DialogMessage & {user?: {nickname?: string, userimg?: string, bot?: number}})[]>('search/message', {
                dialog_id: dialog.id, key: String(key ?? ''), search_type: 'text', take: 50,
            })
            return (Array.isArray(data) ? data : []).map(message => ({
                id: message.id,
                userid: message.userid,
                nickname: message.user?.nickname || '',
                userimg: message.user?.userimg || '',
                bot: !!message.user?.bot,
                text: oneLine(descText(message)),
                time: serverTimeToMs(message.created_at),
            }))
        },

        // 空名称由原生拦下
        'group.rename': ({dialogId, name}: {dialogId: unknown, name: unknown}) =>
            changed(dialogId, dialog => saveGroup(dialog, imageOf(dialog.avatar), String(name ?? '').trim())),
        'group.setAvatar': ({dialogId, image64}: {dialogId: unknown, image64: unknown}) => changed(dialogId, async dialog => {
            const image = await uploadImage64(String(image64 ?? ''), AVATAR_CROP)
            return saveGroup(dialog, [image], dialog.name ?? '')
        }),
        // 群主、管理员在前，其余按入群时间
        'group.members': async ({dialogId}: {dialogId: unknown}) => {
            const dialog = await loadDialog(dialogId)
            const list = await loadMemberUsers(dialog.id)
            const latest = current(dialog.id)
            return sortMembers(latest, list).map(item => {
                const role = memberRole(latest, item.userid)
                return {...toNativeMember(item), role: role === 'member' ? '' : role}
            })
        },
        'group.addMembers': async ({dialogId, userids}: {dialogId: unknown, userids: unknown}) => {
            const dialog = await loadDialog(dialogId)
            return {msg: await addMembers(dialog.id, Array.isArray(userids) ? userids.map(Number).filter(id => id > 0) : [])}
        },
        'group.removeMember': async ({dialogId, userid}: {dialogId: unknown, userid: unknown}) => {
            const dialog = await loadDialog(dialogId)
            return {msg: await kickMember(dialog.id, Number(userid))}
        },
        'group.setDeputy': ({dialogId, userid, deputy}: {dialogId: unknown, userid: unknown, deputy?: unknown}) =>
            changed(dialogId, dialog => setDeputy(dialog, Number(userid), !!deputy)),
        'group.transfer': ({dialogId, userid}: {dialogId: unknown, userid: unknown}) =>
            changed(dialogId, dialog => transferOwner(dialog, Number(userid))),
        // 退出、解散后网页同时移除该会话
        'group.exit': async ({dialogId}: {dialogId: unknown}) => ({msg: await leaveGroup((await loadDialog(dialogId)).id, 'exit')}),
        'group.disband': async ({dialogId}: {dialogId: unknown}) => ({msg: await leaveGroup((await loadDialog(dialogId)).id, 'disband')}),

        'bot.info': async ({dialogId}: {dialogId: unknown}) => {
            const dialog = await editableBot(dialogId)
            return botData(dialog, await loadBotInfo(dialog.dialog_user!.userid))
        },
        // 只传改动的字段；image64 为新头像
        'bot.save': botSave,
        'bot.prompt': async ({dialogId}: {dialogId: unknown}) => ({value: await loadAiPrompt((await loadDialog(dialogId)).id)}),
        'bot.savePrompt': async ({dialogId, value}: {dialogId: unknown, value?: unknown}) =>
            ({msg: await saveAiPrompt((await loadDialog(dialogId)).id, String(value ?? ''))}),
    }
}
