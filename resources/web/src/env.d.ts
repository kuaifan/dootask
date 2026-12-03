/// <reference types="vite/client" />

/**
 * 页面启动时注入的系统信息
 * - 网页：后端 resources/views/main.blade.php
 * - Electron / App 内置资源：electron/build.js 生成的 config.js
 */
interface SystemInfo {
    title: string
    loginLogo: string
    debug: 'yes' | 'no'
    version: string
    origin: string
    homeUrl: string | null
    apiUrl: string | null
}

interface Window {
    systemInfo: SystemInfo
}

declare module 'markdown-it-link-attributes' {
    import type {PluginWithOptions} from 'markdown-it'
    const plugin: PluginWithOptions<{attrs: Record<string, string>}>
    export default plugin
}

/** App 原生全屏编辑页的脚本文本（vite.config.mts 的 editorPagePlugin 单独打包） */
declare module 'virtual:editor-page/*' {
    const script: string
    export default script
}
