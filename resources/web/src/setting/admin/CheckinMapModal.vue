<script setup lang="ts">
/**
 * 定位签到「允许签到位置」选点弹窗（宽 1000，窄屏上下排布）
 * - 左侧 iframe 加载选点页；选点页发回中心点和半径，改半径时通知选点页重画圆
 * - 「确定」才把位置交回表单
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {userUrl} from '@/app/user-url'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {type MapPoint, mapSelectPath, type MapType, parseMapMessage, RADIUS_MAX, RADIUS_MIN} from './admin-setting'

const props = defineProps<{
    type: MapType
    mapKey: string
    point: MapPoint
}>()

const emit = defineEmits<{
    select: [point: MapPoint]
}>()

const open = defineModel<boolean>('open', {default: false})
const frame = useTemplateRef<HTMLIFrameElement>('frame')
const current = ref<MapPoint>({radius: RADIUS_MIN})
const src = ref('')

watch(open, value => {
    if (value) {
        current.value = {...props.point}
        src.value = userUrl(apiUrl(mapSelectPath(props.type, props.mapKey, props.point)))
    }
})

useEventListener(window, 'message', (event: MessageEvent) => {
    if (!open.value || event.source !== frame.value?.contentWindow) {
        return
    }
    const point = parseMapMessage(props.type, event.data)
    if (point) {
        current.value = point
    }
})

const radius = computed({
    get: () => current.value.radius,
    set: value => {
        if (value === null) {
            return
        }
        current.value = {...current.value, radius: value}
        frame.value?.contentWindow?.postMessage({action: 'update_radius', radius: value}, '*')
    },
})

function confirm() {
    emit('select', {...current.value})
    open.value = false
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('允许签到位置')" :width="1000">
        <div class="flex h-[700px] flex-col gap-5 md:h-[500px] md:flex-row">
            <iframe v-if="open" ref="frame" class="min-h-0 flex-1 rounded-xl border-0" :src="src" />
            <div class="flex flex-col md:w-70 md:border-l md:border-separator md:pl-5">
                <h4 class="mb-4 text-[16px] font-semibold text-text">{{ $L('签到半径设置') }}</h4>
                <DooInputNumber v-model="radius" :min="RADIUS_MIN" :max="RADIUS_MAX" :precision="0">
                    <template #append>{{ $L('[distance_unit].米') }}</template>
                </DooInputNumber>
                <dl class="my-4 space-y-2 rounded-md bg-surface-2 p-3 text-[14px]">
                    <div class="flex justify-between">
                        <dt class="text-text-2">{{ $L('经度') }}</dt>
                        <dd class="font-medium text-text">{{ current.lng ?? '-' }}</dd>
                    </div>
                    <div class="flex justify-between">
                        <dt class="text-text-2">{{ $L('纬度') }}</dt>
                        <dd class="font-medium text-text">{{ current.lat ?? '-' }}</dd>
                    </div>
                    <div class="flex justify-between">
                        <dt class="text-text-2">{{ $L('半径') }}</dt>
                        <dd class="font-medium text-text">{{ current.radius }} {{ $L('[distance_unit].米') }}</dd>
                    </div>
                </dl>
                <p class="mt-auto rounded-md border-l-3 border-info bg-info-soft p-3 text-[13px] leading-snug text-text">
                    <template v-if="type === 'baidu'">{{ $L('点击地图选择中心位置，拖拽圆形边缘调整半径，或在上方输入框直接设置半径值') }}</template>
                    <template v-else>{{ $L('点击地图选择中心位置，在上方输入框中设置签到半径值') }}</template>
                </p>
            </div>
        </div>
        <template #footer>
            <DooButton @click="open = false">{{ $L('关闭') }}</DooButton>
            <DooButton type="primary" @click="confirm">{{ $L('确定') }}</DooButton>
        </template>
    </DooModal>
</template>
