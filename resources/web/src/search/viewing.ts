/**
 * 搜索正在搜什么（AI 助手页面上下文用）：桌面端弹窗是否开着，弹窗与手机端搜索页各自的关键词
 */
import {shallowReactive} from 'vue'

export const searchViewing = shallowReactive({
    modalOpen: false,
    modalKeyword: '',
    pageKeyword: '',
})
