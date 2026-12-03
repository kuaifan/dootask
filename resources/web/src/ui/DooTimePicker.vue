<script setup lang="ts">
/**
 * 时间选择（时:分）：v-model 为 'HH:mm'；type="timerange" 时为 ['HH:mm', 'HH:mm']（两端都选了才更新），清空后单个为 ''、范围为 []
 * 传入的值可以不补零（如 '8:30'）；选的过程中值随时更新，点「确定」或点外面收起
 *
 * <DooTimePicker v-model="time" />
 * <DooTimePicker v-model="range" type="timerange" :placeholder="$L('请选择签到时间')" />
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {Clock} from 'lucide-vue-next'
import DooButton from './DooButton.vue'
import DooPickerShell from './DooPickerShell.vue'
import DooTimeColumns from './DooTimeColumns.vue'
import type {ButtonSize} from './button'
import {parseTime} from './date'
import type {Placement} from './popper'
import {useNarrow} from './viewport'
import {$L} from '@/i18n'

const {type = 'time', clearable = true, ...props} = defineProps<{
    type?: 'time' | 'timerange'
    placeholder?: string
    placement?: Placement
    clearable?: boolean
    disabled?: boolean
    size?: ButtonSize
}>()

const model = defineModel<string | string[]>({default: ''})
const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    clear: []
}>()

const narrow = useNarrow()
const timeColumns = useTemplateRef<InstanceType<typeof DooTimeColumns>[]>('timeColumns')
// 面板里正在选的时间，没选的一端为 ''
const draft = ref<string[]>([])

const isRange = computed(() => type === 'timerange')

// 当前值（'HH:mm' 数组；没有值为 []）
const current = computed<string[]>(() => {
    if (isRange.value) {
        const list = Array.isArray(model.value) ? model.value.map(parseTime) : []
        return list.length === 2 && list[0] && list[1] ? list : []
    }
    const time = Array.isArray(model.value) ? '' : parseTime(model.value)
    return time ? [time] : []
})

const text = computed(() => current.value.join(' ~ '))
const placeholderText = computed(() => props.placeholder || $L('请选择时间'))

watch(open, value => {
    if (value) {
        draft.value = current.value.length > 0 ? [...current.value] : (isRange.value ? ['', ''] : [''])
        void nextTick(() => timeColumns.value?.forEach(item => item.scroll(false)))
    }
})

function close() {
    open.value = false
}

function pickTime(index: number, time: string) {
    const list = [...draft.value]
    list[index] = time
    draft.value = list
    if (list.every(Boolean)) {
        model.value = isRange.value ? list : list[0]!
    }
}

function clear() {
    model.value = isRange.value ? [] : ''
    emit('clear')
    close()
}
</script>

<template>
    <DooPickerShell
        v-model:open="open"
        :text="text"
        :placeholder="placeholderText"
        :icon="Clock"
        :clearable="clearable"
        :disabled="disabled"
        :size="size"
        :placement="placement"
        @clear="clear"
    >
        <template #panel>
            <div class="flex flex-col text-[14px] text-text">
                <div class="flex justify-center gap-4 px-3 py-2">
                    <div v-for="(time, index) in draft" :key="index" class="flex flex-col items-center gap-1.5" :class="narrow && 'max-w-50 flex-1'">
                        <div v-if="isRange" class="text-[13px] leading-6 text-text-2">{{ index === 0 ? $L('开始时间') : $L('结束时间') }}</div>
                        <DooTimeColumns ref="timeColumns" :model-value="time" :narrow="narrow" @update:model-value="pickTime(index, $event)" />
                    </div>
                </div>
                <div class="flex justify-end gap-2 border-t border-separator" :class="narrow ? 'px-4 py-2.5' : 'px-3 py-2'">
                    <DooButton v-if="clearable" size="small" @click="clear">{{ $L('清空') }}</DooButton>
                    <DooButton type="primary" size="small" @click="close">{{ $L('确定') }}</DooButton>
                </div>
            </div>
        </template>
    </DooPickerShell>
</template>
