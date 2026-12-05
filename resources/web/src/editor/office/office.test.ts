import {describe, expect, it} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {OFFICE_AI_BRIDGE_GUID, officeConfig, officeDocumentKey, officeFileType} from './office'

const options = {token: 't', user: {id: '1', name: 'a'}, language: 'zh-CHT' as const, dark: true, electron: false}

describe('officeFileType', () => {
    it('类型映射为扩展名，扩展名原样', () => {
        expect(officeFileType('word')).toBe('docx')
        expect(officeFileType('xls')).toBe('xls')
    })
})

describe('officeConfig', () => {
    it('可编辑：编辑模式、回调地址、补扩展名、繁体与深色', () => {
        const config = officeConfig({type: 'excel', name: 'a', url: 'file/content/?id=1', documentKey: '1-100', callbackId: 1}, options)
        expect(config.document).toEqual({
            fileType: 'xlsx',
            title: 'a.xlsx',
            key: 'xlsx-1-100',
            url: 'http://nginx/api/file/content/?id=1&token=t',
        })
        expect(config.editorConfig.mode).toBe('edit')
        expect(config.editorConfig.callbackUrl).toBe('http://nginx/api/file/content/office?id=1&dootask-token=t')
        expect(config.editorConfig.lang).toBe('zh-TW')
        expect(config.editorConfig.customization.uiTheme).toBe('theme-night')
    })

    it('没有回调为查看模式；Electron 标题置空', () => {
        const config = officeConfig({type: 'docx', name: 'b.docx', url: 'dialog/msg/download/', documentKey: 'k'}, {...options, electron: true})
        expect(config.editorConfig.mode).toBe('view')
        expect(config.editorConfig.callbackUrl).toBeNull()
        expect(config.document.title).toBe(' ')
        expect(config.document.url).toBe('http://nginx/api/dialog/msg/download/?token=t')
    })

    it('未传 pluginConfigUrl 时不挂载 AI 桥接插件', () => {
        const config = officeConfig({type: 'excel', name: 'sales', url: 'file/content/?id=9', documentKey: '9-100', callbackId: 9}, options)
        expect(config.editorConfig.plugins).toBeUndefined()
    })

    it('传入 pluginConfigUrl 时挂载后台 AI 桥接插件并自动启动', () => {
        const url = 'https://demo.dootask.com/ai/assets/office-ai-bridge/config.json'
        const config = officeConfig(
            {type: 'excel', name: 'sales', url: 'file/content/?id=9', documentKey: '9-100', callbackId: 9},
            {...options, pluginConfigUrl: url},
        )
        expect(config.editorConfig.plugins).toEqual({
            autostart: [OFFICE_AI_BRIDGE_GUID],
            pluginsData: [url],
        })
    })
})

describe('文档标识', () => {
    it('id-更新时间戳，历史版本加后缀', () => {
        const unix = dayjs('2026-11-15 09:00:00').unix()
        expect(officeDocumentKey({id: 3, update_at: '2026-11-15 09:00:00'})).toBe(`3-${unix}`)
        expect(officeDocumentKey({id: 3, update_at: '2026-11-15 09:00:00'}, 8)).toBe(`3-${unix}-8`)
    })
})
