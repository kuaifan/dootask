/**
 * 消息列表给气泡的上下文（provide / inject）：气泡里的点击交给列表处理
 * - 定位、打开回复列表、切换表情回应、打开消息菜单等需要列表状态的操作都走这里，气泡本身只管显示
 */
import {inject, provide, type InjectionKey} from 'vue'
import type {Dialog, DialogMessage} from '../types'

export interface MessageListContext {
    readonly dialog: Dialog | undefined
    /** 回复列表：只显示某条消息和它的回复 */
    readonly msgId: number
    /** 只读（合并转发详情） */
    readonly readonly: boolean
    /** 列表里的消息（点图片时组成查看器列表） */
    readonly messages: readonly DialogMessage[]
    /** 筛选待办时，我还没完成的待办消息 */
    readonly myTodoIds: ReadonlySet<number>
    /** 定位到消息 */
    locate(id: number): void
    /** 打开某条消息的回复列表 */
    openReplies(message: DialogMessage): void
    /** 切换自己的表情回应 */
    toggleEmoji(message: DialogMessage, symbol: string): void
    /** 打开某个表情的回应详情 */
    showEmojiUsers(message: DialogMessage, symbol: string): void
    /** 打开合并转发详情 */
    openMergeForward(message: DialogMessage): void
    /** 消息菜单开着的那条（气泡加阴影） */
    readonly menuId: number
    /**
     * 打开消息菜单：bubble 为气泡，point 为右键 / 长按的位置，target 为按到的元素（图片、链接补复制项）
     * atPoint：鼠标右键时菜单弹在右键位置，否则（长按）摆在气泡上方 / 下方
     */
    openMenu(message: DialogMessage, bubble: HTMLElement, point: {x: number, y: number}, target: Element, atPoint: boolean): void
    /** 撤回占位的"重新编辑"：没有输入框的列表（回复列表）不提供 */
    readonly reEdit?: (message: DialogMessage) => void
    /** 右键 / 长按头像 @ 对方：没有输入框的列表不提供 */
    readonly mention?: (userid: number) => void
    /** 机器人消息里的快捷指令：set 替换输入框内容（.mark-set），insert 插到光标处（.mark-insert）；没有输入框的列表不提供 */
    readonly fill?: (text: string, mode: FillMode) => void
}

export type FillMode = 'set' | 'insert'

const KEY: InjectionKey<MessageListContext> = Symbol('message-list')

export function provideMessageList(context: MessageListContext): void {
    provide(KEY, context)
}

export function useMessageListContext(): MessageListContext {
    const context = inject(KEY)
    if (!context) {
        throw new Error('[dialog] 气泡必须放在消息列表里')
    }
    return context
}

/** 只读列表（合并转发详情、待办消息）：只显示，不能操作；合并转发消息可以再点开 */
export function provideReadonlyMessageList(messages: () => readonly DialogMessage[], openMergeForward: (message: DialogMessage) => void = () => {}): void {
    provideMessageList({
        dialog: undefined,
        msgId: 0,
        readonly: true,
        get messages() {
            return messages()
        },
        myTodoIds: new Set(),
        locate: () => {},
        openReplies: () => {},
        toggleEmoji: () => {},
        showEmojiUsers: () => {},
        openMergeForward,
        menuId: 0,
        openMenu: () => {},
    })
}
