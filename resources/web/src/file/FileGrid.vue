<script setup lang="ts">
/**
 * 文件网格视图：图标（图片显示缩略图，加载失败退回类型图标）、共享标记、名称
 * - 悬停（仅鼠标）显示勾选框和更多按钮；竖屏在已有选中项时每项都显示勾选框，没有时都不显示
 * - 共享的文件：别人的显示所有者头像（悬停看共享权限），自己的显示共享图标；
 *   在共享文件夹里时显示创建者头像（悬停看创建时间）
 * - 选中、菜单打开中的项加底色；剪切中的项变淡；编辑名称的项换成输入框
 * - 右键、长按（触屏）发 menu；每项带 data-id，供定位、抖动高亮、框选
 */
import {reactive} from 'vue'
import {Ellipsis, Users} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {createLongPress} from '@/ui/long-press'
import UserAvatarTip from '@/user/UserAvatarTip.vue'
import {useUserStore} from '@/user/store'
import FileIcon from './FileIcon.vue'
import FileNameInput from './FileNameInput.vue'
import {fileFullName, fileThumb} from './list'
import type {FileItem} from './store'

export interface FileEditing {
    id: number
    saving: boolean
}

const {files, selection, parentShare = false, shearIds = [], operateId = 0, editing = null} = defineProps<{
    files: FileItem[]
    selection: number[]
    /** 当前文件夹在共享文件夹里 */
    parentShare?: boolean
    shearIds?: number[]
    /** 菜单打开中的文件 */
    operateId?: number
    editing?: FileEditing | null
}>()

const editName = defineModel<string>('editName', {default: ''})

const emit = defineEmits<{
    open: [file: FileItem]
    toggle: [file: FileItem]
    /** 更多按钮、右键：在元素或鼠标位置弹出；长按：在按下的位置弹出 */
    menu: [file: FileItem, target: Element | {x: number, y: number}]
    editSubmit: []
    editCancel: []
}>()

const user = useUserStore()
const thumbErrors = reactive(new Set<number>())
const press = createLongPress((point, target) => {
    const file = files.find(item => item.id === Number((target as HTMLElement).dataset['id']))
    if (file) {
        emit('menu', file, point)
    }
})

function thumbOf(file: FileItem): string {
    return thumbErrors.has(file.id) ? '' : fileThumb(file)
}

function onContextmenu(file: FileItem, event: MouseEvent) {
    // 触屏的长按也会触发 contextmenu，交给长按处理
    if ((event as PointerEvent).pointerType !== 'touch') {
        emit('menu', file, {x: event.clientX, y: event.clientY})
    }
}
</script>

<template>
    <ul class="grid justify-between" :class="windowState.portrait ? 'grid-cols-[repeat(auto-fill,80px)] gap-1' : 'grid-cols-[repeat(auto-fill,100px)] gap-x-3 gap-y-0.5'">
        <li v-for="file in files" :key="file.id" class="h-31" :class="windowState.portrait ? 'w-20' : 'w-25'">
            <div
                class="group relative flex h-full cursor-pointer flex-col items-center justify-between rounded-[5px]"
                :class="[
                    selection.includes(file.id) || operateId === file.id ? 'bg-fill' : !windowState.portrait && 'hover:bg-fill-hover',
                    shearIds.includes(file.id) && 'opacity-38',
                ]"
                :data-id="file.id"
                @click="emit('open', file)"
                @contextmenu.prevent.stop="onContextmenu(file, $event)"
                @pointerdown="press.down"
                @pointermove="press.cancel"
                @pointerup="press.cancel"
                @pointercancel="press.cancel"
            >
                <div
                    v-if="windowState.portrait ? selection.length > 0 : true"
                    class="absolute z-1 transition-opacity duration-200"
                    :class="windowState.portrait
                        ? 'top-1 left-1'
                        : ['top-px left-1', selection.includes(file.id) || operateId === file.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100']"
                    @click.stop="emit('toggle', file)"
                >
                    <DooCheckbox :model-value="selection.includes(file.id)" class="pointer-events-none" />
                </div>
                <div
                    v-if="!windowState.portrait"
                    class="absolute top-0.5 right-0.5 z-1 flex transition-opacity duration-200"
                    :class="operateId === file.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'"
                    @click.stop="emit('menu', file, $event.currentTarget as Element)"
                >
                    <DooIcon :icon="Ellipsis" class="box-content px-[5px] py-0.5 text-[16px] text-text-4 transition-colors duration-200 hover:text-text-2" />
                </div>
                <div class="relative mt-3 size-16 shrink-0" :class="thumbOf(file) && 'overflow-hidden rounded-lg'">
                    <div v-if="thumbOf(file)" class="absolute top-1/2 left-1/2 flex size-[72%] -translate-1/2 overflow-hidden rounded-md">
                        <img :src="thumbOf(file)" alt="" class="block size-full object-cover" draggable="false" @error="thumbErrors.add(file.id)">
                    </div>
                    <FileIcon v-else :type="file.type" :share="!!file.share" class="absolute inset-0 size-full" />
                    <div
                        v-if="file.share || parentShare"
                        class="absolute right-0 bottom-0 flex size-5 scale-90 items-center justify-center rounded-full bg-primary text-[16px] text-on-accent"
                    >
                        <template v-if="file.share">
                            <DooIcon v-if="file.userid === user.userId" :icon="Users" />
                            <UserAvatarTip v-else :userid="file.userid" :size="20">
                                <p>{{ $L('共享权限') }}: {{ file.permission === 1 ? $L('读/写') : $L('只读') }}</p>
                            </UserAvatarTip>
                        </template>
                        <UserAvatarTip v-else :userid="file.created_id" :size="20">
                            <p v-if="file.created_id !== file.userid"><strong>{{ $L('成员创建于') }}: {{ file.created_at }}</strong></p>
                            <p v-else>{{ $L('所有者创建于') }}: {{ file.created_at }}</p>
                        </UserAvatarTip>
                    </div>
                </div>
                <FileNameInput
                    v-if="editing?.id === file.id"
                    v-model="editName"
                    :saving="editing.saving"
                    class="mx-1 mt-[11px] mb-1"
                    @submit="emit('editSubmit')"
                    @cancel="emit('editCancel')"
                />
                <div v-else class="flex-1 mt-[11px] mb-[5px] line-clamp-2 w-full px-1 text-center text-[12px] leading-4 break-all text-text-2" :title="file.name">
                    {{ fileFullName(file) }}
                </div>
            </div>
        </li>
    </ul>
</template>
