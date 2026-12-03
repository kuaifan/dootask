<script setup lang="ts">
/**
 * 文件名输入框（新建、重命名）：出现时聚焦并全选
 * - 名称里的 \ / : * ? " < > | 输入时就去掉
 * - 回车、失焦提交，Esc 取消；保存中禁用并转圈
 * - 点击、按下不传给外面的文件项（不打开、不开始框选）
 */
import {nextTick, onMounted, useTemplateRef} from 'vue'
import type DooInput from '@/ui/DooInput.vue'
import {cleanFileName} from './list'

const {saving = false} = defineProps<{
    saving?: boolean
}>()

const name = defineModel<string>({required: true})

const emit = defineEmits<{
    submit: []
    cancel: []
}>()

const field = useTemplateRef<InstanceType<typeof DooInput>>('field')

onMounted(() => nextTick(() => {
    field.value?.focus()
    field.value?.select()
}))

function update(value: string | number) {
    const clean = cleanFileName(String(value))
    name.value = clean
    // 去掉的字符没让值变化时，输入框里不会重新同步，手动改回去
    const element = field.value?.input
    if (element && element.value !== clean) {
        element.value = clean
    }
}
</script>

<template>
    <div class="relative" @click.stop @pointerdown.stop @contextmenu.stop>
        <DooInput
            ref="field"
            :model-value="name"
            class="[--input-font:13px]! [--input-height:24px]! [--input-padding:5px]!"
            :disabled="saving"
            @update:model-value="update"
            @enter="emit('submit')"
            @blur="emit('submit')"
            @keydown.esc="emit('cancel')"
        />
        <div v-if="saving" class="absolute inset-y-0 right-1.5 flex items-center text-[10px]"><DooSpin /></div>
    </div>
</template>
