/**
 * OnlyOffice 编辑器配置
 * - 文档地址、回调地址给 OnlyOffice 服务端用，走容器内网 http://nginx/api/
 * - 只读或历史版本用查看模式、不传回调；没登录时用本地生成的访客身份
 */
import type {LanguageName} from '@/i18n'
import {dayjs} from '@/utils/dayjs'

const INNER_API = 'http://nginx/api/'
export const OFFICE_AI_BRIDGE_GUID = 'asc.{D007A5C0-A1B2-4C3D-8E9F-D007A5C0A101}'

export interface OfficeSource {
    /** 文件类型（word / excel / ppt）或扩展名 */
    type: string
    /** 文件名，没有扩展名时补上 */
    name: string
    ext?: string
    /** 下载地址（接口路径，不含 token），如 file/content/?id=1 */
    url: string
    /** 文档标识（内容变了就要变），如 文件id-更新时间戳 */
    documentKey: string
    /** 可编辑时保存回调用的文件 id；不传为查看模式 */
    callbackId?: number
}

export interface OfficeUser {
    id: string
    name: string
    image?: string
}

/** 文档标识：id-更新时间戳（接口带 only_update_at 返回的 id、update_at），历史版本再加后缀 */
export function officeDocumentKey({id, update_at}: {id: number, update_at: string}, historyId = 0): string {
    return `${id}-${dayjs(update_at).unix()}${historyId > 0 ? `-${historyId}` : ''}`
}

/** word / excel / ppt 映射为 docx / xlsx / pptx，其他（已是扩展名）原样 */
export function officeFileType(type: string): string {
    return {word: 'docx', excel: 'xlsx', ppt: 'pptx'}[type] ?? type
}

export function officeLang(language: LanguageName): string {
    return language === 'zh-CHT' ? 'zh-TW' : language
}

export function officeConfig(
    source: OfficeSource,
    options: {token: string, user: OfficeUser, language: LanguageName, dark: boolean, electron: boolean, pluginConfigUrl?: string},
) {
    const fileType = officeFileType(source.type)
    const title = source.name.includes('.') ? source.name : `${source.name}.${source.ext || fileType}`
    const separator = source.url.includes('?') ? '&' : '?'
    const edit = source.callbackId !== undefined
    return {
        document: {
            fileType,
            // Electron 窗口标题由客户端管，编辑器里不再显示
            title: options.electron ? ' ' : title,
            key: `${fileType}-${source.documentKey}`,
            url: `${INNER_API}${source.url}${separator}token=${encodeURIComponent(options.token)}`,
        },
        editorConfig: {
            mode: edit ? 'edit' : 'view',
            lang: officeLang(options.language),
            user: options.user,
            customization: {
                uiTheme: options.dark ? 'theme-night' : 'theme-white',
                forcesave: true,
                help: false,
            },
            ...options.pluginConfigUrl
                ? {
                        plugins: {
                            autostart: [OFFICE_AI_BRIDGE_GUID],
                            pluginsData: [options.pluginConfigUrl],
                        },
                    }
                : {},
            callbackUrl: edit ? `${INNER_API}file/content/office?id=${source.callbackId}&dootask-token=${encodeURIComponent(options.token)}` : null,
        },
    }
}
