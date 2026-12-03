<script setup lang="ts">
import {RouterView, useRoute} from 'vue-router'
import AiAssistant from '@/ai/AiAssistant.vue'
import {useMicroAppStore} from '@/microapp/store'
import {isElectron} from '@/platform/env'
import MediaViewer from '@/media/MediaViewer.vue'
import MeetingManager from '@/meeting/MeetingManager.vue'
import {useAiSuggestionCommand} from '@/task/ai-suggestion'
import LayerHost from '@/ui/layer/LayerHost.vue'
import {useUserStore} from '@/user/store'
import ClientUpdateModal from './ClientUpdateModal.vue'
import {useAppExceptions} from './exceptions'
import FloatSpinner from './FloatSpinner.vue'
import {useMainWindowTitleBar} from './title-bar'
import {useVersionCheck} from './version-check'
import WechatGuide from './WechatGuide.vue'

const route = useRoute()
const user = useUserStore()
const microApps = useMicroAppStore()

useAppExceptions()
useVersionCheck()
useAiSuggestionCommand()
useMainWindowTitleBar()
</script>

<template>
    <RouterView />
    <LayerHost />
    <MediaViewer />
    <template v-if="!route.meta.overlay">
        <MeetingManager />
        <AiAssistant v-if="user.userId > 0 && microApps.assistantVisible" />
    </template>
    <FloatSpinner />
    <WechatGuide />
    <ClientUpdateModal v-if="isElectron" />
</template>
