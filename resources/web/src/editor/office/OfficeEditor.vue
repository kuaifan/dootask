<script setup lang="ts">
/**
 * Office 编辑器（OnlyOffice，脚本由站点 office/ 提供）：铺满父元素
 * - 加载 api.js 失败显示"组件加载失败！"
 * - 配置（见 office.ts）先交给 file/office/token 签名再创建编辑器；接口 404 时提示服务器版本过低
 * - 没登录时用 IDB 里的访客编号（没有就随机生成）；查看模式禁止下载
 * - 文档地址、标识、模式变了重新创建
 */
import {onBeforeUnmount, ref, useTemplateRef, watch} from 'vue'
import {ApiError, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L, languageName} from '@/i18n'
import {isElectron} from '@/platform/env'
import {apiUrl} from '@/platform/url'
import {idbGet, idbSet} from '@/storage/idb'
import {themeName} from '@/system/theme'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'
import {loadScript} from '@/utils/load-script'
import {officeConfig, type OfficeSource, type OfficeUser} from './office'

interface DocEditor {
    destroyEditor(): void
}

declare global {
    interface Window {
        DocsAPI?: {DocEditor: new (id: string, config: Record<string, unknown>) => DocEditor}
    }
}

declare module '@/storage/idb' {
    interface IdbSchema {
        /** OnlyOffice 访客编号（没登录时查看文件用） */
        officeViewer: number
    }
}

const source = defineProps<OfficeSource>()

const user = useUserStore()
const container = useTemplateRef<HTMLElement>('container')
const loading = ref(0)
const failed = ref(false)

let editor: DocEditor | null = null
let requestKey = 0
let placeholderSeq = 0

function destroy() {
    editor?.destroyEditor()
    editor = null
    container.value?.replaceChildren()
}

async function viewerUser(): Promise<OfficeUser> {
    if (user.userId > 0) {
        return {id: String(user.userId), name: user.info.nickname ?? ''}
    }
    let viewer = await idbGet('officeViewer')
    if (!viewer) {
        viewer = 1000 + Math.floor(Math.random() * 99000)
        await idbSet('officeViewer', viewer)
    }
    return {id: `viewer_${viewer}`, name: `Viewer_${viewer}`}
}

async function create() {
    const key = ++requestKey
    destroy()
    failed.value = false
    loading.value++
    try {
        try {
            await loadScript(apiUrl('../office/web-apps/apps/api/documents/api.js'))
        } catch {
            failed.value = true
            return
        }
        const config = officeConfig({...source}, {
            token: user.token,
            user: await viewerUser(),
            language: languageName,
            dark: themeName.value === 'dark',
            electron: isElectron,
        })
        const {data} = await post<{token: string}>('file/office/token', {config})
        if (key !== requestKey || !container.value || !window.DocsAPI) {
            return
        }
        const placeholder = document.createElement('div')
        placeholder.id = `office-${++placeholderSeq}`
        container.value.append(placeholder)
        editor = new window.DocsAPI.DocEditor(placeholder.id, {...config, token: data.token})
        if (source.callbackId === undefined) {
            container.value.querySelector<HTMLIFrameElement>('iframe[name="frameEditor"]')?.addEventListener('load', event => {
                (event.target as HTMLIFrameElement).contentWindow?.postMessage('disableDownload', '*')
            })
        }
    } catch (error) {
        if (error instanceof ApiError && error.message.includes('404 not found')) {
            void dialog.info({title: $L('版本过低'), content: $L('服务器版本过低，请升级服务器。')})
        } else {
            alertApiError(error)
        }
    } finally {
        loading.value--
    }
}

watch(() => [source.url, source.documentKey, source.callbackId], () => void create(), {immediate: true, flush: 'post'})

onBeforeUnmount(() => {
    requestKey++
    destroy()
})
</script>

<template>
    <div class="relative size-full">
        <div ref="container" class="absolute inset-0 *:size-full" />
        <div v-if="loading > 0" class="absolute inset-0 z-10 flex items-center justify-center"><DooSpin /></div>
        <DooAlert v-else-if="failed" class="absolute top-1/2 left-1/2 z-10 -translate-1/2" type="danger" show-icon>{{ $L('组件加载失败！') }}</DooAlert>
    </div>
</template>
