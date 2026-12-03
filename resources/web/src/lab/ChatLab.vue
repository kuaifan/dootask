<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef} from 'vue'
import ReverseList, {type ReverseListExpose} from '@/ui/ReverseList.vue'
import LabNavbar from './LabNavbar.vue'

interface Message {
    id: number
    text: string
    image: boolean
}

/** 窗口最多保留多少条 */
const WINDOW = 200
const PAGE = 30

const words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua'.split(' ')
function makeMessage(id: number): Message {
    const length = 3 + ((id * 7919) % 40)
    return {id, text: Array.from({length}, (_, i) => words[(id + i) % words.length]).join(' '), image: id % 9 === 0}
}

const total = ref(1000)
const start = ref(970)
const end = ref(1000)
const loading = ref(false)
const highlight = ref<number | null>(null)
const auto = shallowRef<ReturnType<typeof setInterval>>()
const loaded = ref(new Set<number>())
const listRef = useTemplateRef<ReverseListExpose>('list')

const items = computed(() => Array.from({length: end.value - start.value}, (_, i) => makeMessage(start.value + i)))

function delay(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms))
}

async function loadOlder() {
    if (loading.value || start.value === 0) {
        return
    }
    loading.value = true
    await delay(400)
    start.value = Math.max(0, start.value - PAGE)
    if (end.value - start.value > WINDOW) {
        end.value = start.value + WINDOW
    }
    loading.value = false
}

async function loadNewer() {
    if (loading.value || end.value === total.value) {
        return
    }
    loading.value = true
    await delay(400)
    end.value = Math.min(total.value, end.value + PAGE)
    if (end.value - start.value > WINDOW) {
        start.value = end.value - WINDOW
    }
    loading.value = false
}

function receive() {
    total.value++
    if (end.value === total.value - 1) {
        end.value = total.value
        if (listRef.value?.atBottom && end.value - start.value > WINDOW) {
            start.value = end.value - WINDOW
        }
    }
}

function toggleAuto() {
    if (auto.value) {
        clearInterval(auto.value)
        auto.value = undefined
    } else {
        auto.value = setInterval(receive, 1000)
    }
}

async function jumpTo(id: number) {
    if (id < start.value || id >= end.value) {
        start.value = Math.max(0, id - 50)
        end.value = Math.min(total.value, id + 50)
        await nextTick()
    }
    listRef.value?.scrollToKey(id)
    highlight.value = id
    setTimeout(() => highlight.value = null, 1500)
}

async function backToLatest() {
    if (end.value !== total.value) {
        end.value = total.value
        start.value = Math.max(0, total.value - PAGE)
        await nextTick()
    }
    listRef.value?.scrollToBottom(true)
}

const scheduled = new Set<number>()
function onImage(id: number) {
    if (!scheduled.has(id)) {
        // 模拟图片加载完撑高
        scheduled.add(id)
        setTimeout(() => loaded.value = new Set(loaded.value).add(id), 300 + (id * 37) % 1200)
    }
    return loaded.value.has(id)
}

onBeforeUnmount(() => clearInterval(auto.value))
</script>

<template>
    <div class="flex h-full flex-col">
        <LabNavbar title="Chat lab" back />
        <div class="flex flex-wrap gap-2 border-b border-separator p-2 text-xs">
            <button class="rounded-block bg-fill px-2 py-1" @click="receive">+1 new</button>
            <button class="rounded-block px-2 py-1" :class="auto ? 'bg-primary text-on-accent' : 'bg-fill'" @click="toggleAuto">Auto 1/s</button>
            <button class="rounded-block bg-fill px-2 py-1" @click="jumpTo(20)">Jump #20</button>
            <button class="rounded-block bg-fill px-2 py-1" @click="jumpTo(500)">Jump #500</button>
            <span class="self-center text-text-3">window {{ start }}–{{ end }} / {{ total }}</span>
        </div>
        <ReverseList
            ref="list"
            class="flex-1"
            :items="items"
            :item-key="m => m.id"
            :has-older="start > 0"
            :has-newer="end < total"
            @load-older="loadOlder"
            @load-newer="loadNewer"
        >
            <template #top>
                <p v-if="start > 0" class="py-3 text-center text-text-3">Loading older…</p>
                <p v-else class="py-3 text-center text-text-3">Beginning of chat</p>
            </template>
            <template #default="{item}">
                <div class="px-3 py-1.5" :class="{'bg-primary-soft': highlight === item.id}">
                    <div class="inline-block max-w-[80%] rounded-block px-3 py-2" :class="item.id % 3 ? 'bg-surface-2 text-text' : 'bg-primary text-on-accent'">
                        <b>#{{ item.id }}</b> {{ item.text }}
                        <div v-if="item.image" class="mt-2 w-48 rounded-block bg-fill-button" :style="{height: onImage(item.id) ? '160px' : '0px'}" />
                    </div>
                </div>
            </template>
            <template #bottom>
                <p v-if="end < total" class="py-3 text-center text-text-3">Loading newer…</p>
            </template>
            <template #overlay="{atBottom, newCount}">
                <button
                    v-if="!atBottom"
                    class="absolute right-4 bottom-4 rounded-full bg-surface-raised px-4 py-2 text-primary-text shadow-md"
                    @click="backToLatest"
                >
                    {{ newCount ? `${newCount} new ↓` : 'Latest ↓' }}
                </button>
            </template>
        </ReverseList>
    </div>
</template>
