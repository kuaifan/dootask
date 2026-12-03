/**
 * 消息页搜索词（会话 / 通讯录各一个）：消息页和会话输入框共用，点输入框时清空
 */
import {reactive} from 'vue'

export type MessengerTab = 'dialog' | 'contacts'

export const messengerKeywords = reactive<Record<MessengerTab, string>>({dialog: '', contacts: ''})

export function clearMessengerSearch(): void {
    messengerKeywords.dialog = ''
    messengerKeywords.contacts = ''
}
