<script setup lang="ts">
/**
 * 语言设置（设置子页 language）：语言平铺，点选后「提交」确认刷新，「重置」回到当前语言
 * - 每项是国旗 + 母语名称，下方小字是当前界面语言里的译名（和母语名称相同时不显示），切错了也认得回来
 * - 横屏三列卡片，竖屏分组列表、右侧对勾
 */
import {ref} from 'vue'
import {Check} from 'lucide-vue-next'
import {RadioGroupItem, RadioGroupRoot} from 'reka-ui'
import {windowState} from '@/app/window-state'
import {$L, languageList, languageName, type LanguageName} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {switchLanguage} from '@/system/language'
import {reloadFromSetting} from './reload'
import SettingForm from './SettingForm.vue'

const languages = Object.keys(languageList) as LanguageName[]

/** 当前界面语言里的译名 */
function localName(language: LanguageName): string {
    switch (language) {
        case 'zh':
            return $L('简体中文')
        case 'zh-CHT':
            return $L('繁体中文')
        case 'en':
            return $L('英语')
        case 'ko':
            return $L('韩语')
        case 'ja':
            return $L('日语')
        case 'de':
            return $L('德语')
        case 'fr':
            return $L('法语')
        case 'id':
            return $L('印尼语')
        case 'ru':
            return $L('俄语')
    }
}

function hint(language: LanguageName): string {
    const name = localName(language)
    return name === languageList[language] ? '' : name
}

/** 繁体中文同样用中国国旗 */
function flagUrl(language: LanguageName): string {
    return apiUrl(`../images/flags/${language === 'zh-CHT' ? 'zh' : language}.svg`)
}

const selected = ref<LanguageName>(languageName)

const ROW = 'relative flex h-14 w-full cursor-pointer items-center gap-3 pr-3 pl-4 text-left text-[15px] text-text outline-none active:bg-dashboard-fill-pressed focus-visible:bg-dashboard-fill-pressed'
const HAIRLINE = 'before:absolute before:top-0 before:right-0 before:left-14 before:h-px before:origin-top before:scale-y-50 before:bg-separator'
const CARD = 'flex min-w-0 cursor-pointer items-center gap-3 rounded-[10px] border-[1.5px] h-15 px-3.5 text-left outline-none transition-colors duration-150 focus-visible:border-focus-ring'
</script>

<template>
    <SettingForm @submit="switchLanguage(selected, reloadFromSetting)" @reset="selected = languageName">
        <RadioGroupRoot
            :model-value="selected"
            :aria-label="$L('选择语言')"
            :class="windowState.portrait ? 'overflow-hidden rounded-xl bg-dashboard-fill' : 'grid max-w-[640px] grid-cols-3 gap-3'"
            @update:model-value="value => selected = value as LanguageName"
        >
            <RadioGroupItem
                v-for="(language, index) in languages"
                :key="language"
                :value="language"
                :class="windowState.portrait
                    ? [ROW, index > 0 && HAIRLINE]
                    : [CARD, language === selected ? 'border-primary bg-primary-soft' : 'border-transparent bg-fill-hover hover:bg-fill']"
            >
                <img :src="flagUrl(language)" alt="" class="h-5 w-7 shrink-0 rounded-[4px] object-cover">
                <span class="min-w-0 flex-1" :class="windowState.portrait && 'flex items-baseline gap-2'">
                    <span class="block truncate" :class="windowState.landscape && 'font-medium text-text'">{{ languageList[language] }}</span>
                    <span v-if="hint(language)" class="block truncate text-text-3" :class="windowState.portrait ? 'text-[13px]' : 'text-[12px]'">{{ hint(language) }}</span>
                </span>
                <DooIcon v-if="language === selected" :icon="Check" class="shrink-0 text-[18px] text-primary" />
            </RadioGroupItem>
        </RadioGroupRoot>
    </SettingForm>
</template>
