<script setup lang="ts">
/**
 * 用户资料卡（命令 user.open）：基础资料 + 扩展资料并行取，取完才弹出（超过 600ms 显示加载圈）
 * - 头部：头像模糊做封面，点头像看大图；共同群组数、项目与任务（有权限才显示）、在线状态
 * - 开始聊天、创建群组（隐藏 AI 时 AI 机器人不显示）；简介、个人信息（邮箱、电话先确认）、个性标签
 * - 打开共同群组里的会话、进入项目时整张卡一起关掉
 * - App 共享 WebView 竖屏里有原生资料页时交给原生页
 */
import {computed, onScopeDispose, ref} from 'vue'
import {Briefcase, Calendar, Mail, MessagesSquare, Phone, Plus, Settings, ThumbsUp, Users, X} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {hideSpinner, showSpinner} from '@/app/status'
import {previewImage} from '@/dialog/message-file'
import {openDialogUser} from '@/dialog/open'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'
import {appSend} from '@/platform/app'
import {openNativeUser} from '@/shared-webview/user'
import {runCommand, registerCommand} from '@/shell/commands'
import {useSystemStore} from '@/system/settings'
import {dialog} from '@/ui/dialog'
import {useUserBasicStore} from '../basic'
import {isAiBotUser} from '../bot'
import {useUserExtraStore} from '../extra'
import {onlineText} from '../online'
import {useUserStore} from '../store'
import UserAvatar from '../UserAvatar.vue'
import UserTagsModal from '../UserTagsModal.vue'
import {commonDialogCounts, loadCommonDialogCount} from './api'
import CommonDialogsModal from './CommonDialogsModal.vue'
import UserWorksModal from './UserWorksModal.vue'

const user = useUserStore()
const basics = useUserBasicStore()
const extras = useUserExtraStore()
const system = useSystemStore()

const open = ref(false)
const userid = ref(0)
const tagsOpen = ref(false)
const commonOpen = ref(false)
const worksOpen = ref(false)

const basic = computed(() => basics.users.get(userid.value))
const extra = computed(() => extras.extras.get(userid.value))
const mine = computed(() => userid.value === user.userId)
const nickname = computed(() => basic.value?.nickname ?? '')
const userimg = computed(() => basic.value?.userimg ?? '')
const email = computed(() => basic.value?.email ?? '')
/** 别人的电话接口不返回，只有自己的 */
const tel = computed(() => mine.value ? String(user.info.tel ?? '') : '')
const online = computed(() => basic.value ? onlineText(basic.value, user.userId) : null)
const commonCount = computed(() => commonDialogCounts.get(userid.value) ?? 0)
const tags = computed(() => extra.value?.personal_tags ?? [])
const actionsHidden = computed(() => !!basic.value && system.appAiHidden && isAiBotUser(basic.value))

async function show(id: number) {
    showSpinner(600)
    try {
        await Promise.all([basics.load(id), extras.load(id)])
        userid.value = id
        tagsOpen.value = commonOpen.value = worksOpen.value = false
        open.value = true
        loadCommonDialogCount(id).catch(error => console.warn('[user-detail]', error))
    } catch (error) {
        alertApiError(error)
    } finally {
        hideSpinner()
    }
}

onScopeDispose(registerCommand('user.open', id => {
    if (Number.isInteger(id) && id > 0 && !openNativeUser(id)) {
        void show(id)
    }
}))

function closeAll() {
    open.value = false
}

async function startChat() {
    try {
        await openDialogUser(userid.value)
        closeAll()
    } catch (error) {
        alertApiError(error)
    }
}

function createGroup() {
    runCommand('group.create', mine.value ? [] : [userid.value])
    closeAll()
}

function viewAvatar() {
    if (userimg.value) {
        previewImage(userimg.value, [])
    }
}

function mailTo() {
    void dialog.confirm({
        content: $L('是否发送邮件给(*)？', nickname.value),
        onOk: () => void window.open(`mailto:${email.value}`),
    })
}

function callTel() {
    void dialog.confirm({
        content: $L('是否拨打电话给 (*)？', nickname.value),
        onOk: () => {
            if (isApp) {
                appSend('callTel', {tel: tel.value})
            } else {
                window.open(`tel:${tel.value}`)
            }
        },
    })
}

const META_LINK = 'cursor-pointer hover:text-primary'
const SEPARATOR = 'opacity-30'
</script>

<template>
    <DooModal v-model:open="open" :width="480" bare>
        <div class="relative h-[180px] shrink-0">
            <!-- 封面不裁切：模糊边缘柔和地淡入正文，横向溢出由弹窗裁掉 -->
            <div
                class="h-[130px] scale-x-150 scale-y-110 bg-primary bg-cover bg-center blur-[40px]"
                :style="userimg ? {backgroundImage: `url(${userimg})`} : undefined"
            />
            <button
                type="button"
                class="absolute top-3 right-3 flex size-8 cursor-pointer items-center justify-center rounded-full text-on-accent hover:bg-on-accent/15"
                :aria-label="$L('关闭')"
                @click="closeAll"
            >
                <DooIcon class="text-[20px]" :icon="X" />
            </button>
            <UserAvatar
                class="absolute! bottom-0 left-1/2 -translate-x-1/2 cursor-pointer rounded-full border-4 border-surface"
                :userid="userid"
                :size="96"
                :dot="false"
                @click="viewAvatar"
            />
        </div>
        <div class="relative overflow-auto px-6 pt-4 pb-6 text-center">
            <h1 class="text-[20px] font-bold break-all text-text">{{ nickname }}</h1>
            <div class="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 text-[13px] text-text-3">
                <span :class="META_LINK" @click="commonOpen = true">
                    {{ mine ? $L('我的群组') : $L('共同群组') }}: <em class="text-primary not-italic">{{ $L('(*)个', commonCount) }}</em>
                </span>
                <template v-if="extra?.works_visible">
                    <span :class="SEPARATOR">|</span>
                    <span :class="META_LINK" @click="worksOpen = true">{{ $L('项目与任务') }}</span>
                </template>
                <template v-if="online">
                    <span :class="SEPARATOR">|</span>
                    <span :title="basic?.line_at ?? undefined">{{ online.text }}</span>
                </template>
            </div>
            <div v-if="!actionsHidden" class="mt-4 flex justify-center gap-3">
                <DooButton type="primary" :icon="MessagesSquare" @click="startChat">{{ $L('开始聊天') }}</DooButton>
                <DooButton :icon="Users" @click="createGroup">{{ $L('创建群组') }}</DooButton>
            </div>
            <p v-if="extra?.introduction" class="mt-4 px-[50px] text-[12px] break-all whitespace-pre-wrap text-text opacity-80">{{ extra.introduction }}</p>
            <div class="mt-6 rounded-lg bg-fill p-4 text-left">
                <h2 class="mb-3 text-[16px] font-medium text-text">{{ $L('个人信息') }}</h2>
                <ul class="text-[14px]">
                    <li class="flex items-start py-2">
                        <DooIcon class="mt-0.5 mr-3 w-5 shrink-0 text-[18px] text-text-3" :icon="Briefcase" />
                        <span class="mr-2 w-16 shrink-0 leading-[22px] text-text-3">{{ $L('职位/职称') }}</span>
                        <span class="min-w-0 flex-1 text-right leading-[22px] font-medium break-words text-text">{{ basic?.profession || '-' }}</span>
                    </li>
                    <li class="flex items-start py-2">
                        <DooIcon class="mt-0.5 mr-3 w-5 shrink-0 text-[18px] text-text-3" :icon="Users" />
                        <span class="mr-2 w-16 shrink-0 leading-[22px] text-text-3">{{ $L('部门') }}</span>
                        <span class="min-w-0 flex-1 text-right leading-[22px] font-medium break-words text-text">{{ basic?.department_name || '-' }}</span>
                    </li>
                    <li class="flex items-start py-2">
                        <DooIcon class="mt-0.5 mr-3 w-5 shrink-0 text-[18px] text-text-3" :icon="Mail" />
                        <span class="mr-2 w-16 shrink-0 leading-[22px] text-text-3">{{ $L('邮箱') }}</span>
                        <span v-if="email" class="min-w-0 flex-1 cursor-pointer text-right leading-[22px] font-medium break-words text-text" @click="mailTo">{{ email }}</span>
                        <span v-else class="flex-1 text-right leading-[22px] font-medium text-text">-</span>
                    </li>
                    <li class="flex items-start py-2">
                        <DooIcon class="mt-0.5 mr-3 w-5 shrink-0 text-[18px] text-text-3" :icon="Phone" />
                        <span class="mr-2 w-16 shrink-0 leading-[22px] text-text-3">{{ $L('电话') }}</span>
                        <span v-if="tel" class="min-w-0 flex-1 cursor-pointer text-right leading-[22px] font-medium break-words text-text" @click="callTel">{{ tel }}</span>
                        <span v-else class="flex-1 text-right leading-[22px] font-medium text-text">-</span>
                    </li>
                    <li v-if="extra?.birthday" class="flex items-start py-2">
                        <DooIcon class="mt-0.5 mr-3 w-5 shrink-0 text-[18px] text-text-3" :icon="Calendar" />
                        <span class="mr-2 w-16 shrink-0 leading-[22px] text-text-3">{{ $L('生日') }}</span>
                        <span class="min-w-0 flex-1 text-right leading-[22px] font-medium break-words text-text">{{ extra.birthday }}</span>
                    </li>
                </ul>
                <!-- 标签与个性标签管理弹窗同款胶囊：描边 + 灰底认可数，自己认可过的主色；点任意标签打开管理 -->
                <div class="mt-3 flex flex-wrap gap-2 border-t border-separator pt-3">
                    <button
                        v-for="tag in tags"
                        :key="tag.id"
                        type="button"
                        class="flex h-[34px] max-w-full cursor-pointer items-center rounded-full pr-[5px] pl-3.5 text-[14px] text-text ring-1 ring-inset"
                        :class="tag.recognized ? 'ring-primary' : 'ring-border hover:ring-text-4'"
                        @click="tagsOpen = true"
                    >
                        <span class="min-w-0 truncate pr-1.5">{{ tag.name }}</span>
                        <span
                            class="flex h-6 shrink-0 items-center gap-[3px] rounded-full px-2 text-[12px]"
                            :class="tag.recognized ? 'bg-primary text-on-accent' : 'bg-fill-pressed text-text-2'"
                        >
                            <DooIcon class="text-[13px]" :icon="ThumbsUp" />{{ tag.recognition_total }}
                        </span>
                    </button>
                    <button
                        type="button"
                        class="flex h-[34px] cursor-pointer items-center gap-1 rounded-full border border-dashed border-border px-3.5 text-[14px] text-text-2 hover:border-text-4 hover:text-text"
                        @click="tagsOpen = true"
                    >
                        <DooIcon class="text-[15px]" :icon="tags.length ? Settings : Plus" />{{ tags.length ? $L('管理') : $L('添加标签') }}
                    </button>
                </div>
            </div>
        </div>
    </DooModal>
    <UserTagsModal v-model:open="tagsOpen" :userid="userid" />
    <CommonDialogsModal v-model:open="commonOpen" :userid="userid" :total="commonCount" :mine="mine" @opened="closeAll" />
    <UserWorksModal v-model:open="worksOpen" :userid="userid" @opened="closeAll" />
</template>
