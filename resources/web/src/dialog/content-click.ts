/**
 * 消息正文（富文本 / Markdown 渲染出的 HTML）里的点击
 * - 加载失败的图片：重新加载
 * - 图片：class="browse" 的和会话里其他图片一起浏览，其余只浏览这条消息里显示的图片
 * - @任务 / @OKR：打开详情
 * - `.open-micro-app` 元素（如审批详情卡片）及其内部：打开元素上配置的微应用
 * - 机器人快捷指令：.mark-set 替换输入框内容，.mark-insert 插到光标处
 * - 待办清单（li[data-list=checked|unchecked]）：只有发送人能勾，点在左侧 18px 的方框上才算；先改界面，失败还原
 */
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {microAppLinkConfig} from '@/microapp/config'
import {runCommand} from '@/shell/commands'
import {useUserStore} from '@/user/store'
import {retryFailedImage} from './image-failed'
import {dialogImages, previewImage} from './message-file'
import type {MediaItem} from '@/shell/commands'
import {useMessageStore} from './messages'
import type {DialogMessage} from './types'
import {useMessageListContext} from './views/context'

/** 待办方框的可点宽度 */
const CHECK_HIT_WIDTH = 18

export function useContentClick(message: () => DialogMessage) {
    const context = useMessageListContext()
    const user = useUserStore()
    const messages = useMessageStore()

    /** 这条消息里显示出来的图片（original-width / height 是缩放前的尺寸） */
    function ownImages(root: HTMLElement): MediaItem[] {
        return [...root.querySelectorAll('img')].filter(img => img.dataset.failedSrc === undefined).map(img => ({
            src: img.currentSrc || img.src,
            width: Number(img.getAttribute('original-width')) || img.naturalWidth,
            height: Number(img.getAttribute('original-height')) || img.naturalHeight,
        }))
    }

    function onImage(target: HTMLImageElement, root: HTMLElement) {
        if (retryFailedImage(target)) {
            return
        }
        const list = target.classList.contains('browse') ? dialogImages(context.messages) : ownImages(root)
        previewImage(target.currentSrc || target.src, list)
    }

    async function onCheck(target: HTMLElement, root: HTMLElement, event: MouseEvent) {
        const item = message()
        if (context.readonly || item.userid !== user.userId || event.clientX - target.getBoundingClientRect().x > CHECK_HIT_WIDTH) {
            return
        }
        const checked = target.dataset.list === 'checked'
        const index = [...root.querySelectorAll('li')].indexOf(target as HTMLLIElement)
        target.dataset.list = checked ? 'unchecked' : 'checked'
        try {
            const {data} = await get<DialogMessage>('dialog/msg/checked', {dialog_id: item.dialog_id, msg_id: item.id, index, checked: checked ? 0 : 1})
            messages.save(data)
        } catch (error) {
            target.dataset.list = checked ? 'checked' : 'unchecked'
            alertApiError(error)
        }
    }

    return function onClick(event: MouseEvent) {
        const target = event.target
        const root = event.currentTarget
        if (!(target instanceof HTMLElement) || !(root instanceof HTMLElement)) {
            return
        }
        const app = target.closest<HTMLElement>('.open-micro-app')
        if (app && root.contains(app)) {
            const request = microAppLinkConfig(app.dataset)
            if (request) {
                runCommand('microapp.open', request)
            }
        } else if (target.matches('.mark-set, .mark-insert')) {
            context.fill?.(target.innerText, target.classList.contains('mark-set') ? 'set' : 'insert')
        } else if (target instanceof HTMLImageElement) {
            onImage(target, root)
        } else if (target.matches('span.mention.task, span.mention.okr')) {
            const id = Number(target.dataset.id) || 0
            if (id > 0) {
                if (target.classList.contains('task')) {
                    runCommand('task.open', id)
                } else {
                    runCommand('okr.open', id)
                }
            }
        } else if (target.matches('li[data-list="checked"], li[data-list="unchecked"]')) {
            void onCheck(target, root, event)
        }
    }
}
