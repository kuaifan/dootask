import {describe, expect, it} from 'vitest'
import {cutText, mergeForwardTitle, messageDesc} from './message-desc'

describe('messageDesc', () => {
    it('文本去掉 HTML，表情、图片换成文字', () => {
        expect(messageDesc({type: 'text', msg: {text: '<p>你好&nbsp;<img class="emoticon" alt="微笑" src="x"></p><p><img class="browse" src="y"></p>'}}))
            .toBe('你好 [微笑] [图片]')
    })

    it('Markdown 有标题取标题，否则去掉标记', () => {
        expect(messageDesc({type: 'text', msg: {type: 'md', text: '前言\n## 周报\n内容'}})).toBe('周报')
        expect(messageDesc({type: 'text', msg: {type: 'md', text: '- **加粗** [链接](http://a)'}})).toBe('加粗 链接')
    })

    it('AI 回复生成中显示状态', () => {
        expect(messageDesc({type: 'text', msg: {text: 'x', ai: {status: 'running'}}})).toBe('正在处理...')
        expect(messageDesc({type: 'text', msg: {text: '...', ai: {status: 'cancelled'}}})).toBe('已停止')
        expect(messageDesc({type: 'text', msg: {text: '...', ai: {status: 'error', error: '回复中断，请重试'}}})).toBe('回复中断，请重试')
        expect(messageDesc({type: 'text', msg: {text: '...', ai: {status: 'error'}}})).toBe('运行失败')
    })

    it('模板通用文字：取第一段，参数代入 (*)', () => {
        expect(messageDesc({type: 'template', msg: {type: 'content', content: '在的'}})).toBe('在的')
        expect(messageDesc({type: 'template', msg: {type: 'content', content: [{content: '将在 (*) 重置', args: ['10:00']}, {content: '第二段'}]}})).toBe('将在 10:00 重置')
        expect(messageDesc({type: 'template', msg: {type: 'content', source: 'api', content: {content: '共(*)条', args: [3]}}})).toBe('共3条')
        expect(messageDesc({type: 'template', msg: {type: 'content', content: '做完了', mentions: [{userid: 1, nickname: '小王'}, {userid: 0}]}})).toBe('@小王 做完了')
        expect(messageDesc({type: 'template', msg: {type: 'task_list', title: '您负责的任务时间已修改（备注：(*)）', title_args: ['改到周五'], list: [{id: 1, name: '写周报'}]}})).toBe('您负责的任务时间已修改（备注：改到周五）: 写周报')
    })

    it('灰色通知：参数代入 (*)', () => {
        expect(messageDesc({type: 'notice', msg: {notice: '(*)将(*)移出群组', args: ['张三', '李四']}})).toBe('张三将李四移出群组')
        expect(messageDesc({type: 'notice', msg: {notice: '取消提示词'}})).toBe('取消提示词')
    })

    it('文件、操作消息、未知类型', () => {
        expect(messageDesc({type: 'file', msg: {type: 'img'}})).toBe('[图片]')
        expect(messageDesc({type: 'file', msg: {name: 'a.pdf'}})).toBe('[文件] a.pdf')
        expect(messageDesc({type: 'top', msg: {action: 'add', data: {type: 'record', msg: {}}}})).toBe('[置顶] [语音]')
        expect(messageDesc({type: 'xxx', msg: {}})).toBe('[未知的消息]')
        expect(messageDesc(null)).toBe('')
    })

    it('超过 50 字截断', () => {
        expect(cutText('一'.repeat(51))).toBe('一'.repeat(50) + '...')
        expect(cutText('一'.repeat(50))).toBe('一'.repeat(50))
    })

    it('合并转发标题', () => {
        expect(mergeForwardTitle({sender_names: ['甲', '乙'], sender_total: 3})).toBe('甲和乙等人的聊天记录')
        expect(mergeForwardTitle({})).toBe('聊天记录')
    })
})
