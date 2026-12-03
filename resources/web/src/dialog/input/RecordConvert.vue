<script setup lang="ts">
/**
 * 语音转文字：全屏深色遮罩，中间是主色气泡里的识别结果（可编辑），底部取消 / 发送原语音 / 发送文字
 * - 识别成功后气泡右上角出现翻译按钮，选语言后重新识别并翻译
 * - 识别失败时发送键变成重试
 */
import {nextTick, ref, useTemplateRef, watch} from 'vue'
import {Check, CircleAlert, Languages, LoaderCircle, Undo2, Volume2} from 'lucide-vue-next'
import {post} from '@/api/client'
import {useLayer} from '@/ui/layer/stack'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import {$L, languageList} from '@/i18n'
import type {RecordResult} from './recorder'

const props = defineProps<{
    dialogId: number
    record: RecordResult
}>()

const emit = defineEmits<{
    text: [text: string]
    voice: []
    close: []
}>()

/** 0 识别中、1 成功、2 失败 */
const status = ref<0 | 1 | 2>(0)
const result = ref('')
const translate = ref('')
const textarea = useTemplateRef<HTMLTextAreaElement>('textarea')
let serial = 0

const {zIndex} = useLayer(ref(true), {onBack: () => emit('close')})

function readBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(reader.result as string)
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
    })
}

async function convert() {
    const id = ++serial
    status.value = 0
    result.value = ''
    try {
        const base64 = await readBase64(props.record.blob)
        const {data} = await post<string>('dialog/msg/convertrecord', {
            dialog_id: props.dialogId,
            base64,
            duration: props.record.duration,
            translate: translate.value,
        })
        if (id !== serial) {
            return
        }
        status.value = data ? 1 : 2
        result.value = data || $L('转文字失败')
    } catch (error) {
        if (id === serial) {
            status.value = 2
            result.value = error instanceof Error ? error.message : $L('转文字失败')
        }
    }
}

watch(result, () => void nextTick(() => {
    const el = textarea.value
    if (el) {
        el.style.height = 'auto'
        el.style.height = `${el.scrollHeight}px`
    }
}))

void convert()

function chooseTranslate(event: MouseEvent) {
    if (status.value !== 1) {
        toast.warning($L('请稍后再试...'))
        return
    }
    openMenu({
        target: event.currentTarget as Element,
        placement: 'bottom-end',
        items: [
            {group: $L('选择翻译结果')},
            {label: $L('不翻译结果'), command: '', checked: !translate.value},
            ...Object.entries(languageList).map(([key, label], index) => ({label, command: key, checked: key === translate.value, divided: index === 0})),
        ],
        onSelect: item => {
            const language = String(item.command ?? '')
            if (language !== translate.value) {
                translate.value = language
                void convert()
            }
        },
    })
}

function sendText() {
    if (status.value === 1) {
        emit('text', result.value)
    } else if (status.value === 2) {
        void convert()
    }
}
</script>

<template>
    <Teleport to="body">
        <div class="pointer-events-auto fixed inset-0 flex flex-col items-center bg-media-scrim" :style="{zIndex}">
            <div class="flex size-full max-w-125 flex-col items-center">
                <div class="flex w-full flex-1 flex-col items-center justify-end">
                    <div class="relative flex w-[88%] translate-y-3 flex-col items-end">
                        <button
                            v-if="status === 1"
                            type="button"
                            class="mr-0.5 mb-2 flex size-6.5 items-center justify-center rounded-full"
                            :class="translate ? 'bg-primary text-on-accent' : 'bg-surface text-text-2 opacity-70'"
                            :aria-label="$L('选择翻译结果')"
                            @click="chooseTranslate"
                        >
                            <Languages class="size-4.5" />
                        </button>
                        <div class="relative w-full rounded-[14px] bg-primary p-4.5 after:absolute after:right-[12%] after:-bottom-3.75 after:border-8 after:border-transparent after:border-t-primary">
                            <textarea
                                ref="textarea"
                                v-model="result"
                                rows="1"
                                class="block max-h-[135px] w-full resize-none bg-transparent text-[18px] leading-[27px] text-on-accent caret-on-accent outline-none placeholder:text-on-accent/70"
                                :placeholder="status === 0 ? '...' : ''"
                                :disabled="status !== 1"
                            />
                        </div>
                    </div>
                </div>
                <ul class="flex w-[88%] flex-1 items-end justify-around text-on-accent">
                    <li class="my-16 flex size-19 cursor-pointer flex-col items-center justify-center gap-1.5" @click="emit('close')">
                        <Undo2 class="size-4.5" />
                        <span class="text-[12px]">{{ $L('取消') }}</span>
                    </li>
                    <li class="my-16 flex size-19 cursor-pointer flex-col items-center justify-center gap-1.5" @click="emit('voice')">
                        <Volume2 class="size-4.5" />
                        <span class="text-[12px]">{{ $L('发送原语音') }}</span>
                    </li>
                    <li class="my-16 flex size-19 cursor-pointer items-center justify-center" @click="sendText">
                        <span
                            class="flex size-full items-center justify-center rounded-full"
                            :class="status === 2 ? 'bg-danger' : 'bg-surface text-primary'"
                        >
                            <LoaderCircle v-if="status === 0" class="size-5.5 animate-spin" />
                            <CircleAlert v-else-if="status === 2" class="size-5.5" />
                            <Check v-else class="size-5.5" />
                        </span>
                    </li>
                </ul>
            </div>
        </div>
    </Teleport>
</template>
