<script setup lang="ts">
/**
 * 表情面板：表情搜索、emoji（按分类）、各表情包三类分页，底部分类条可左右滚动
 * - 桌面浮在输入框上方（宽 376）；移动铺在输入框下方（撑满宽度），emoji 页右下角带删除键
 * - emoji 交给输入框插入；表情包、搜索结果直接发送
 * - keyword：打开时带进搜索框的文字（输入框里 1–8 个字且无空格时）
 * - emojiOnly：只有 emoji 页、没有底部分类条（消息菜单"更多"表情回应）
 */
import {computed, nextTick, onMounted, ref, useTemplateRef, watch, type Component} from 'vue'
import {
    Apple, Car, ChevronLeft, ChevronRight, Delete, Flag, Leaf, Lightbulb, LoaderCircle, Music, Search, Smile, Volleyball,
} from 'lucide-vue-next'
import {useTouch} from '@/ui/viewport'
import {toast} from '@/ui/toast'
import {$L} from '@/i18n'
import {emojis, loadEmojiData, searchStickers, stickerPacks, type EmojiCategory, type Sticker} from './emoji-data'

const {keyword = '', bottom = false, emojiOnly = false} = defineProps<{
    keyword?: string
    /** 移动：铺在输入框下方，带删除键 */
    bottom?: boolean
    emojiOnly?: boolean
}>()

const emit = defineEmits<{
    emoji: [text: string, event: MouseEvent]
    sticker: [item: Sticker, event: MouseEvent]
    delete: []
}>()

const CATEGORIES: {type: EmojiCategory, icon: Component}[] = [
    {type: 'p', icon: Smile},
    {type: 'n', icon: Leaf},
    {type: 'd', icon: Apple},
    {type: 's', icon: Music},
    {type: 'a', icon: Volleyball},
    {type: 't', icon: Car},
    {type: 'o', icon: Lightbulb},
    {type: 'f', icon: Flag},
]
const SEARCH_DELAY = 300

const touch = useTouch()
const menu = useTemplateRef<HTMLElement>('menu')
/** search、emoji 或表情包的 path */
const tab = ref('emoji')
const category = ref<EmojiCategory>('p')
const searchKey = ref(keyword)
const searchList = ref<Sticker[]>([])
const searching = ref(false)
const menuScroll = ref({left: 0, max: 0})
let searchedKey: string | null = null
let searchTimer: ReturnType<typeof setTimeout> | undefined

const menuItems = computed(() => [
    {key: 'search', name: '', icon: ''},
    {key: 'emoji', name: '', icon: ''},
    ...stickerPacks.value.map(pack => ({key: pack.path, name: pack.name, icon: pack.icon})),
])
const emojiList = computed(() => emojis.value.filter(item => item.category === category.value))
const stickers = computed(() => tab.value === 'search'
    ? searchList.value
    : stickerPacks.value.find(pack => pack.path === tab.value)?.list ?? [])

onMounted(() => {
    void loadEmojiData().then(() => nextTick(updateMenuScroll)).catch(() => {})
})

watch([tab, searchKey], () => {
    if (tab.value !== 'search' || searchedKey === searchKey.value) {
        return
    }
    searchedKey = searchKey.value
    searching.value = true
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => {
        const key = searchKey.value
        searchStickers(key).then(list => {
            if (key !== searchKey.value) {
                return
            }
            searchList.value = list
            if (list.length === 0) {
                toast.warning($L('没有搜索到任何表情'))
            }
        }, () => {
            searchList.value = []
            toast.warning($L('搜索结果为空'))
        }).finally(() => {
            searching.value = false
        })
    }, SEARCH_DELAY)
})

function updateMenuScroll() {
    const el = menu.value
    if (el) {
        menuScroll.value = {left: el.scrollLeft, max: el.scrollWidth - el.clientWidth}
    }
}

/** 鼠标滚轮竖着滚时横向滚动分类条（触控板本来就能横滚，不处理） */
function onMenuWheel(event: WheelEvent) {
    if (touch.value || !menu.value || (Math.abs(event.deltaY) < 10 && event.deltaMode === 0)) {
        return
    }
    event.preventDefault()
    menu.value.scrollLeft += event.deltaY
}

function scrollMenu(direction: -1 | 1) {
    const el = menu.value
    el?.scrollTo({left: el.scrollLeft + direction * (el.clientWidth - 68), behavior: 'smooth'})
}
</script>

<template>
    <div class="relative flex flex-col" :class="bottom ? 'mt-2 w-full overflow-hidden rounded-t-2xl bg-surface' : 'w-94 bg-surface-overlay'" @mousedown.prevent>
        <div class="flex flex-col" :class="bottom ? 'h-61.5' : 'h-70'">
            <div v-if="tab === 'search'" class="shrink-0 px-2 pt-2" @mousedown.stop>
                <DooInput v-model="searchKey" :placeholder="$L('搜索表情')" clearable>
                    <template #prefix>
                        <DooIcon :icon="searching ? LoaderCircle : Search" :class="searching && 'animate-spin'" />
                    </template>
                </DooInput>
            </div>
            <div v-else-if="tab === 'emoji'" class="flex justify-between shrink-0 items-center overflow-auto bg-fill">
                <button
                    v-for="item in CATEGORIES"
                    :key="item.type"
                    type="button"
                    class="flex h-10 w-11.5 items-center justify-center rounded-t"
                    :class="item.type === category ? 'bg-surface-raised text-primary' : 'text-text-2'"
                    @click="category = item.type"
                >
                    <component :is="item.icon" class="size-4.5" />
                </button>
            </div>
            <DooScrollbar class="h-0 flex-1">
                <ul
                    v-if="tab === 'emoji'"
                    class="emoji-font grid justify-between p-2"
                    :class="bottom ? 'grid-cols-[repeat(auto-fill,50px)]' : 'grid-cols-[repeat(auto-fill,40px)]'"
                >
                    <li
                        v-for="item in emojiList"
                        :key="item.name"
                        class="cursor-pointer text-center select-none active:rounded-lg active:bg-fill-pressed"
                        :class="bottom ? 'size-12.5 text-[28px] leading-[50px]' : 'size-10 text-[22px] leading-10'"
                        :title="item.name"
                        @click="emit('emoji', item.text, $event)"
                    >
                        {{ item.text }}
                    </li>
                    <!-- 给右下角的删除键留位置 -->
                    <template v-if="bottom">
                        <li class="h-15" />
                        <li class="h-15" />
                    </template>
                </ul>
                <ul
                    v-else
                    class="grid justify-between p-2"
                    :class="bottom ? 'grid-cols-[repeat(auto-fill,80px)]' : 'grid-cols-[repeat(auto-fill,72px)]'"
                >
                    <li
                        v-for="(item, index) in stickers"
                        :key="index"
                        class="group cursor-pointer p-2 select-none"
                        :class="bottom ? 'size-20' : 'size-18'"
                        @click="emit('sticker', item, $event)"
                    >
                        <img
                            :src="item.src"
                            :alt="item.name"
                            :title="item.name"
                            class="pointer-events-none size-full object-contain transition-transform duration-300"
                            :class="!touch && 'group-hover:scale-140'"
                        >
                    </li>
                </ul>
            </DooScrollbar>
        </div>
        <button
            v-if="bottom && tab === 'emoji'"
            type="button"
            class="absolute right-3 bottom-15 flex items-center justify-center rounded-lg bg-fill-pressed px-3.5 py-2.5 text-text-2"
            :aria-label="$L('删除')"
            @click="emit('delete')"
        >
            <Delete class="size-6" />
        </button>
        <div v-if="!emojiOnly" class="relative shrink-0">
            <button
                v-if="!touch && menuScroll.left > 34"
                type="button"
                class="absolute inset-y-0 left-0 z-3 flex w-8.5 items-center justify-center shadow-[10px_0_10px_-10px_var(--color-mask)]"
                :class="bottom ? 'bg-fill' : 'bg-surface-2'"
                @click="scrollMenu(-1)"
            >
                <ChevronLeft class="size-4" />
            </button>
            <ul
                ref="menu"
                class="flex w-full items-center overflow-x-auto [scrollbar-width:none]"
                :class="bottom ? 'h-12 bg-fill p-1' : 'h-10 bg-surface-2'"
                @scroll="updateMenuScroll"
                @wheel="onMenuWheel"
            >
                <li
                    v-for="item in menuItems"
                    :key="item.key"
                    class="relative flex h-full w-12 shrink-0 cursor-pointer items-center justify-center"
                    :class="tab === item.key && !bottom && 'bg-surface-raised'"
                    @click="tab = item.key"
                >
                    <span v-if="tab === item.key && bottom" class="absolute size-9 rounded-lg bg-fill-pressed" />
                    <Search v-if="item.key === 'search'" class="relative size-4.5" />
                    <span v-else-if="item.key === 'emoji'" class="emoji-font relative text-[22px]">😀</span>
                    <img v-else :src="item.icon" :alt="item.name" :title="item.name" class="relative size-6">
                </li>
            </ul>
            <button
                v-if="!touch && menuScroll.left < menuScroll.max - 48"
                type="button"
                class="absolute inset-y-0 right-0 z-3 flex w-8.5 items-center justify-center shadow-[-10px_0_10px_-10px_var(--color-mask)]"
                :class="bottom ? 'bg-fill' : 'bg-surface-2'"
                @click="scrollMenu(1)"
            >
                <ChevronRight class="size-4" />
            </button>
        </div>
    </div>
</template>

<style scoped>
.emoji-font {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji";
}
</style>
