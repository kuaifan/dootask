/**
 * 打开会话
 * - 本地没有这个会话时先拉一次（300ms 后才显示加载）
 * - 竖屏：进会话页（manage-dialog，要定位的消息放在 msg 参数）；App 共享 WebView 里安装包带原生会话页时交给原生页
 * - 横屏：设为当前会话；消息页右侧显示它，其他页面弹出会话弹窗（已打开时置顶）
 * - 独立页里（Electron 子窗口、浏览器新标签）：另开会话独立窗口；会话独立页里打开的就是本会话时原地定位
 * - ⌘ / Ctrl + 点击（app/new-window-click）：另开会话独立窗口（要先向服务端要会话的，点击时就记下）
 * - 当前会话被删除后关闭；横屏访问会话页地址时改到消息页里打开
 */
import {onScopeDispose, reactive, ref, shallowRef, watch, watchEffect} from 'vue'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {recentClickOrigin, type ClickOrigin} from '@/app/click-origin'
import {goForward} from '@/app/navigation'
import {isNewWindowClick} from '@/app/new-window-click'
import {openWindow} from '@/app/open'
import {router} from '@/app/router'
import {singleWindowOptions} from '@/app/single'
import {windowState} from '@/app/window-state'
import {electronInvoke, electronSend} from '@/platform/electron'
import {env} from '@/platform/env'
import {apiUrl} from '@/platform/url'
import {useBadgeStore} from '@/shell/badges'
import {shellOpenNative} from '@/shared-webview/shell'
import {registerCommand} from '@/shell/commands'
import {closeMaskedLayers} from '@/ui/layer/stack'
import {useDraftStore} from './drafts'
import {messengerKeywords} from './messenger-search'
import {dialogNum, dialogUnread} from './rules'
import {useDialogStore} from './store'
import type {Dialog} from './types'

/** 横屏的当前会话（会话独立页里是本页的会话）；msgId 是要定位的消息，seq 每次打开加一（再次定位同一条消息也能触发） */
export const currentDialog = reactive({id: 0, msgId: 0, seq: 0})

/** 横屏不在消息页时显示会话浮窗 */
export const dialogModalOpen = ref(false)

/** 浮窗弹出动画的起点（最近一次真实点击坐标，没有则从浮窗中心弹出） */
export const dialogModalOrigin = shallowRef<ClickOrigin | null>(null)

/** 关闭会话延迟清理的序号，防止关闭期间重新打开或切到消息页后被旧回调清空 */
let closeSeq = 0

/** 会话弹窗已打开时再打开会话：弹窗置顶 */
const modalRaisers = new Set<() => void>()

export function onDialogModalRaise(raise: () => void): () => void {
    modalRaisers.add(raise)
    return () => modalRaisers.delete(raise)
}

/** newWindow 默认取调用时这次点击有没有按着 ⌘ / Ctrl */
export async function openDialog(dialogId: number, msgId = 0, newWindow = isNewWindowClick(), origin: ClickOrigin | null = recentClickOrigin()): Promise<void> {
    const dialogs = useDialogStore()
    if (dialogId > 0 && !dialogs.find(dialogId)) {
        await dialogs.loadOne(dialogId, 300)
    }
    const routeName = String(router.currentRoute.value.name ?? '')
    if (newWindow && dialogId > 0) {
        openDialogWindow(dialogId, msgId)
        return
    }
    if (routeName.startsWith('single-')) {
        if (routeName === 'single-dialog' && dialogId === currentDialog.id) {
            Object.assign(currentDialog, {msgId, seq: currentDialog.seq + 1})
        } else {
            openDialogWindow(dialogId, msgId)
        }
        return
    }
    if (dialogId > 0 && shellOpenNative('dialog', {dialogId, msgId})) {
        return
    }
    if (windowState.portrait) {
        goForward({name: 'manage-dialog', params: {dialogId}, query: msgId > 0 ? {msg: msgId} : {}})
        return
    }
    showDialogModal(dialogId, msgId, origin)
}

/** 横屏设为当前会话：消息页右侧显示，其他页面弹出会话浮窗（已打开时置顶） */
export function showDialogModal(dialogId: number, msgId = 0, origin: ClickOrigin | null = recentClickOrigin()): void {
    closeSeq++
    const switched = currentDialog.id !== dialogId
    Object.assign(currentDialog, {id: dialogId, msgId, seq: currentDialog.seq + 1})
    if (router.currentRoute.value.name !== 'manage-messenger') {
        if (dialogModalOpen.value) {
            if (switched) {
                dialogModalOrigin.value = origin
            }
            modalRaisers.forEach(raise => raise())
        } else {
            dialogModalOrigin.value = origin
        }
        dialogModalOpen.value = true
    }
}

/** 独立窗口打开会话（Electron 同一会话只开一个窗口，选项见 singleWindowOptions） */
export function openDialogWindow(dialogId: number, msgId = 0): void {
    openWindow(apiUrl(`../single/dialog/${dialogId}${msgId > 0 ? `?msg=${msgId}` : ''}`), {
        name: `dialog-${dialogId}`,
        title: useDialogStore().find(dialogId)?.name || ' ',
        window: singleWindowOptions('dialog'),
    })
}

/**
 * 独立窗口内切换会话：
 * - Electron 子窗口若目标会话已开着另一个独立窗口，直接聚焦那个窗口（避免重复打开两个同会话窗口）
 * - 否则当前独立窗口原地无刷切换，并同步更新 Electron 窗口名（窗口标题由 SingleDialogPage 的 usePageTitle 同步）
 */
export async function switchDialogWindow(dialogId: number): Promise<void> {
    if (dialogId <= 0) {
        return
    }
    if (env.isSubWindow) {
        const existing = await electronInvoke<{id: number} | null>('getChildWindow', `dialog-${dialogId}`)
        if (existing) {
            openDialogWindow(dialogId)
            return
        }
        electronSend('updateWindow', {name: `dialog-${dialogId}`})
    }
    await router.replace({name: 'single-dialog', params: {dialogId}})
}

/** 关闭横屏的当前会话（弹窗先关，等关闭动画开始后再清当前会话，避免重渲染卡住动画首帧） */
export function closeDialog(): void {
    useDraftStore().flushDraft()
    dialogModalOpen.value = false
    const seq = ++closeSeq
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (seq === closeSeq && !dialogModalOpen.value) {
            currentDialog.id = 0
            currentDialog.msgId = 0
        }
    }))
}

/** 关闭会话弹窗并跳到消息页打开该会话（顺便收起下方遮住页面的弹窗 / 抽屉、清空旧搜索词） */
export function openDialogInMessenger(dialogId: number): void {
    useDraftStore().flushDraft()
    closeSeq++
    dialogModalOpen.value = false
    if (currentDialog.id !== dialogId) {
        Object.assign(currentDialog, {id: dialogId, msgId: 0, seq: currentDialog.seq + 1})
    }
    messengerKeywords.dialog = ''
    closeMaskedLayers()
    goForward({name: 'manage-messenger', params: {dialogAction: 'dialog'}})
}

/** 打开和某人的单聊：本地没有时向服务端要（没有会自动创建） */
export async function openDialogUser(userid: number): Promise<void> {
    const newWindow = isNewWindowClick()
    const origin = recentClickOrigin()
    const dialogs = useDialogStore()
    let dialog = dialogs.findUser(userid)
    if (!dialog) {
        const {data} = await get<Dialog>('dialog/open/user', {userid}, {spinner: 600})
        dialogs.save(data)
        dialog = data
    }
    await openDialog(dialog.id, 0, newWindow, origin)
}

/** 告诉服务端打开了会话（机器人据此发欢迎语等） */
export function reportDialogOpen(dialogId: number): void {
    get('dialog/open/event', {dialog_id: dialogId}).catch(error => console.warn('[dialog]', error))
}

/** 登记打开会话的命令（主框架、独立页各登记一份），返回撤销函数 */
export function registerDialogCommands(): () => void {
    const offs = [
        registerCommand('dialog.open', id => {
            openDialog(id).catch(alertApiError)
        }),
        registerCommand('dialog.locate', ({dialogId, msgId}) => {
            openDialog(dialogId, msgId).catch(alertApiError)
        }),
        registerCommand('dialog.openUser', userid => {
            openDialogUser(userid).catch(alertApiError)
        }),
    ]
    return () => offs.forEach(off => off())
}

/** 主框架挂载期间：登记打开会话的命令、同步消息角标、当前会话没了就关闭 */
export function useDialogShell(): void {
    const dialogs = useDialogStore()
    const badges = useBadgeStore()

    watchEffect(() => {
        const counts = {unread: 0, mention: 0, todo: 0, total: 0}
        for (const dialog of dialogs.visible) {
            counts.unread += dialogUnread(dialog, false)
            counts.mention += dialog.mention ?? 0
            counts.todo += dialog.todo_num ?? 0
            counts.total += dialogNum(dialog)
        }
        Object.assign(badges.messages, counts)
    })

    // 横屏打开了移动端会话页地址（直接访问、转屏）：换成消息页里打开
    watch(() => !windowState.portrait && router.currentRoute.value.name === 'manage-dialog', landscape => {
        if (!landscape) {
            return
        }
        const {params, query} = router.currentRoute.value
        // 要等换到消息页再打开（否则会弹出会话弹窗），所以直接用 router.replace
        router.replace({name: 'manage-messenger'})
            .then(() => openDialog(Number(params['dialogId']), Number(query['msg']) || 0))
            .catch(alertApiError)
    }, {immediate: true})

    // 带着无遮罩聊天浮窗主动切到消息页时，自动收起浮窗并保留当前会话给消息页右侧承接
    watch(() => router.currentRoute.value.name === 'manage-messenger', inMessenger => {
        if (inMessenger && dialogModalOpen.value) {
            useDraftStore().flushDraft()
            closeSeq++
            dialogModalOpen.value = false
        }
    })

    watch(() => currentDialog.id > 0 && !dialogs.find(currentDialog.id), gone => {
        if (gone) {
            closeDialog()
        }
    })

    onScopeDispose(registerDialogCommands())
}
