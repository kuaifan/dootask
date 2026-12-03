<script setup lang="ts">
/**
 * 图表编辑器（drawio，嵌入模式的 iframe）：铺满父元素
 * - 网页加载站点的 drawio/webapp/，Electron 用客户端自带的资源
 * - 只读时用 lightbox 模式、不显示编辑界面；标题、主题、语言在打开时定下
 * - 协议：init 后发 load（带 xml，开自动保存）；load 时没有内容就发 template 让用户选模板；autosave 回传 xml；save emit save
 * - 外面改了内容（重新加载、还原）再发一次 load
 */
import {ref, useTemplateRef, watch} from 'vue'
import {languageName} from '@/i18n'
import {isElectron} from '@/platform/env'
import {apiUrl, originUrl} from '@/platform/url'
import {themeName} from '@/system/theme'
import type {FileContentData} from './content'
import FileFrame from './FileFrame.vue'

const {title = '', readonly = false} = defineProps<{
    title?: string
    readonly?: boolean
}>()

const model = defineModel<FileContentData>({required: true})

const emit = defineEmits<{
    save: []
}>()

const frame = useTemplateRef<InstanceType<typeof FileFrame>>('frame')
const loading = ref(true)
/** 最近一次发给 / 收到 drawio 的内容，相同的不再发 */
let synced = ''

/** 创建时定下来（改了要重载 iframe，会丢掉撤销记录） */
const src = (() => {
    const query = new URLSearchParams({
        title,
        chrome: readonly ? '0' : '1',
        lightbox: readonly ? '1' : '0',
        ui: themeName.value === 'dark' ? 'dark' : 'kennedy',
        lang: languageName === 'zh-CHT' ? 'zh-tw' : languageName,
        offline: '1',
        pwa: '0',
        embed: '1',
        noLangIcon: '1',
        noExitBtn: '1',
        noSaveBtn: '1',
        saveAndExit: '0',
        spin: '1',
        proto: 'json',
    })
    return isElectron ? originUrl(`drawio/webapp/index.html?${query}`) : apiUrl(`../drawio/webapp/?${query}`)
})()

function sendContent() {
    synced = JSON.stringify(model.value)
    frame.value?.post(JSON.stringify({action: 'load', autosave: 1, xml: model.value['xml']}))
}

function onMessage(data: Record<string, unknown>) {
    switch (data['event']) {
        case 'init':
            loading.value = false
            sendContent()
            break
        case 'load':
            if (model.value['xml'] === undefined) {
                frame.value?.post(JSON.stringify({action: 'template'}))
            }
            break
        case 'autosave':
            model.value = {xml: data['xml'] as string}
            synced = JSON.stringify(model.value)
            break
        case 'save':
            emit('save')
            break
    }
}

watch(model, value => {
    if (!loading.value && JSON.stringify(value) !== synced) {
        sendContent()
    }
})
</script>

<template>
    <div class="relative size-full">
        <FileFrame ref="frame" :src @message="onMessage" />
        <div v-if="loading" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
    </div>
</template>
