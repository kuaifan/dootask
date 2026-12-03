<script setup lang="ts">
/**
 * 设置首页（竖屏）：顶部资料卡（含个性标签）进个人设置，圆角卡片分组列表（图标带浅色底块），底部退出登录
 * - 语言、主题右侧显示当前值，版本右侧显示客户端版本（App 多一个「检查更新」）
 */
import {computed} from 'vue'
import {ChevronRight} from 'lucide-vue-next'
import {checkAppUpdate} from '@/app/app-update'
import {$L, languageList, languageName} from '@/i18n'
import {isApp} from '@/platform/env'
import NavBar from '@/shell/mobile/NavBar.vue'
import {themeLabel, themeMode} from '@/system/theme'
import {useVersionStore} from '@/system/version'
import UserAvatar from '@/user/UserAvatar.vue'
import {useUserExtraStore} from '@/user/extra'
import {useUserStore} from '@/user/store'
import {clientVersion, openSetting} from './actions'
import type {SettingMenuItem, SettingTone} from './menu'
import {serverInfo} from './server-info'

defineProps<{groups: SettingMenuItem[][]}>()

const user = useUserStore()
const version = useVersionStore()
const extras = useUserExtraStore()

const tags = computed(() => extras.extras.get(user.userId)?.personal_tags ?? [])

const values = computed<Partial<Record<SettingMenuItem['path'], string>>>(() => ({
    'language': languageList[languageName],
    'theme': themeLabel(themeMode.value, true),
    'version-show': clientVersion(),
    'device': serverInfo.deviceCount > 0 ? String(serverInfo.deviceCount) : '',
}))

const TONES: Record<SettingTone, string> = {
    primary: 'bg-primary-soft text-primary-text',
    info: 'bg-info-soft text-info-text',
    warning: 'bg-warning-soft text-warning-text',
    danger: 'bg-danger-soft text-danger-text',
    neutral: 'bg-fill text-text-2',
}

const CARD = 'mx-4 shrink-0 overflow-hidden rounded-xl bg-dashboard-fill'
const ROW = 'relative flex h-14 cursor-pointer items-center pr-3 pl-4 text-[15px] text-text active:bg-dashboard-fill-pressed'
// 组内各行之间的细线，从图标右侧开始
const HAIRLINE = 'before:absolute before:top-0 before:right-0 before:left-[58px] before:h-px before:origin-top before:scale-y-50 before:bg-separator'
</script>

<template>
    <!-- 标题栏在滚动区外：下拉越界回弹时只有内容移动，标题栏和滚动条都不跟着走 -->
    <div class="flex flex-col overflow-hidden! bg-mobile-page [--mobile-header-bg:var(--color-mobile-page)]">
        <NavBar :title="$L('设置')" />
        <div class="flex min-h-0 flex-1 flex-col overflow-auto pb-[calc(24px+var(--safe-bottom))]">
            <div :class="CARD" class="mt-2 flex cursor-pointer items-center gap-3.5 py-5 pr-3 pl-4 active:bg-dashboard-fill-pressed" @click="openSetting('personal')">
                <UserAvatar :userid="user.userId" :size="64" :dot="false" />
                <div class="min-w-0 flex-1">
                    <div class="truncate text-[18px] leading-6 font-semibold text-text">{{ user.info.nickname }}</div>
                    <div class="mt-0.5 truncate text-[13px] leading-[18px] text-text-3">{{ user.info.email }}</div>
                    <!-- 只显示一行：放不下的标签换到第二行被裁掉 -->
                    <div v-if="tags.length" class="mt-2 flex h-[22px] flex-wrap gap-1.5 overflow-hidden">
                        <span
                            v-for="tag in tags"
                            :key="tag.id"
                            class="block h-[22px] max-w-full truncate rounded-full px-2 text-[12px] leading-[22px]"
                            :class="tag.recognized ? 'bg-primary-soft text-primary-text' : 'bg-fill text-text-2'"
                        >
                            {{ tag.name }}
                        </span>
                    </div>
                </div>
                <DooIcon class="shrink-0 text-[18px] text-text-4" :icon="ChevronRight" />
            </div>
            <ul v-for="(group, index) in groups" :key="index" :class="CARD" class="mt-5">
                <li
                    v-for="(item, row) in group"
                    :key="item.path"
                    :class="[ROW, row > 0 && HAIRLINE, item.danger && 'text-danger']"
                    @click="openSetting(item.path)"
                >
                    <span class="mr-3 flex size-[30px] shrink-0 items-center justify-center rounded-lg" :class="TONES[item.tone ?? 'neutral']">
                        <DooIcon class="text-[18px]" :icon="item.icon!" />
                    </span>
                    <span class="min-w-0 flex-1 truncate">{{ item.name }}</span>
                    <span v-if="values[item.path]" class="ml-3 shrink-0 text-[14px] text-text-3">{{ values[item.path] }}</span>
                    <button
                        v-if="item.path === 'version-show' && isApp"
                        type="button"
                        class="ml-2.5 h-7 shrink-0 cursor-pointer rounded-full bg-primary-soft px-3 text-[13px] font-medium text-primary-text active:opacity-70"
                        @click.stop="checkAppUpdate(true)"
                    >
                        {{ $L('检查更新') }}
                    </button>
                    <DooBadge v-if="item.path === 'version' && version.clientNewVersion" class="ml-3" size="small" :text="version.clientNewVersion" />
                    <DooBadge v-if="item.path === 'system-update' && version.systemNewVersion" class="ml-3" size="small" :text="version.systemNewVersion" />
                    <DooIcon v-if="item.path !== 'version-show'" class="ml-auto shrink-0 pl-1.5 text-[18px] text-text-4" :icon="ChevronRight" />
                </li>
            </ul>
            <button
                type="button"
                :class="CARD"
                class="mt-5 h-14 cursor-pointer text-center text-[15px] font-medium text-danger active:bg-dashboard-fill-pressed"
                @click="openSetting('logout')"
            >
                {{ $L('退出登录') }}
            </button>
        </div>
    </div>
</template>
