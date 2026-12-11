<script setup lang="ts">
/**
 * APP 推送设置（应用中心「APP 推送」打开）：DooPush 服务模式与推送内容格式（完整 / 隐私 / 自定义）
 */
import {computed, nextTick, ref, watch} from 'vue'
import {Bell} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {useSystemStore} from '@/system/settings'
import SettingForm from '../SettingForm.vue'
import FormTip from '../system/FormTip.vue'
import SectionTitle from '../system/SectionTitle.vue'
import {
    APP_PUSH_DEFAULTS,
    APP_PUSH_MAX_CONTENT,
    APP_PUSH_MAX_TITLE,
    formatAppPushPreview,
    useAdminSetting,
} from './admin-setting'

type TemplateField = 'custom_title' | 'custom_content' | 'custom_group_title' | 'custom_group_content'

const system = useSystemStore()
const {form, loading, submit, reset} = useAdminSetting('apppush', APP_PUSH_DEFAULTS)

const activeField = ref<TemplateField>('custom_content')
let activeInput: HTMLInputElement | null = null

const appName = computed(() => system.settings.system_alias || window.systemInfo?.title || 'DooTask')

const templateVars = computed(() => [
    {token: '{app}', label: $L('系统名称')},
    {token: '{dialog}', label: $L('会话名称')},
    {token: '{sender}', label: $L('发送人')},
    {token: '{group}', label: $L('群名称')},
    {token: '{content}', label: $L('消息内容')},
])

const previewSample = computed(() => ({
    app: appName.value,
    sender: $L('张三'),
    group: $L('项目讨论群'),
    content: $L('下午三点开会，记得准时参加'),
    privacyBody: $L('您有一条新消息'),
}))

const privatePreview = computed(() => form.value ? formatAppPushPreview(form.value, previewSample.value, false) : null)
const groupPreview = computed(() => form.value ? formatAppPushPreview(form.value, previewSample.value, true) : null)

// 首次切到自定义模式且未填过模板时，预填隐私友好的默认模板，降低上手门槛
watch(
    () => form.value?.content_mode,
    (mode, prev) => {
        if (!form.value || mode !== 'custom' || !prev) {
            return
        }
        if (!form.value.custom_title && !form.value.custom_content) {
            form.value.custom_title = '{app}'
            form.value.custom_content = $L('您有一条新消息')
        }
    },
)

watch(
    () => form.value?.custom_group_enable,
    (enable, prev) => {
        if (!form.value || enable !== 'open' || !prev) {
            return
        }
        if (!form.value.custom_group_title && !form.value.custom_group_content) {
            form.value.custom_group_title = form.value.custom_title || '{app}'
            form.value.custom_group_content = form.value.custom_content || $L('您有一条新消息')
        }
    },
)

function onFieldFocus(field: TemplateField, event: FocusEvent) {
    activeField.value = field
    activeInput = event.target instanceof HTMLInputElement ? event.target : null
}

function insertToken(token: string) {
    const current = form.value
    if (!current) {
        return
    }
    const field = activeField.value === 'custom_group_title' || activeField.value === 'custom_group_content'
        ? (current.custom_group_enable === 'open' ? activeField.value : 'custom_content')
        : activeField.value
    const max = field === 'custom_title' || field === 'custom_group_title' ? APP_PUSH_MAX_TITLE : APP_PUSH_MAX_CONTENT
    const raw = current[field] ?? ''
    const input = activeInput
    const start = input && document.activeElement === input && input.selectionStart !== null ? input.selectionStart : raw.length
    const end = input && document.activeElement === input && input.selectionEnd !== null ? input.selectionEnd : raw.length
    const next = raw.slice(0, start) + token + raw.slice(end)
    if (next.length > max) {
        return
    }
    current[field] = next
    if (input && document.activeElement === input) {
        const cursor = start + token.length
        void nextTick(() => input.setSelectionRange(cursor, cursor))
    }
}
</script>

<template>
    <SettingForm class="h-full" drawer :loading="loading" :disabled="!form" @submit="submit" @reset="reset">
        <div v-if="!form" class="flex justify-center py-16"><DooSpin /></div>
        <div v-else>
            <SectionTitle>{{ $L('DooPush 推送') }}</SectionTitle>
            <DooForm :model="form">
                <DooFormItem :label="$L('推送服务')">
                    <div class="w-full">
                        <DooRadioGroup v-model="form.doopush">
                            <DooRadio value="system">{{ $L('系统配置') }}</DooRadio>
                            <DooRadio value="custom">{{ $L('自定义') }}</DooRadio>
                            <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                        </DooRadioGroup>
                        <FormTip v-if="form.doopush === 'system'">{{ $L('使用官方推送服务，无需配置。') }}</FormTip>
                        <FormTip v-else-if="form.doopush === 'custom'">{{ $L('使用自己的 DooPush 应用，需搭配自行打包的 App。') }}</FormTip>
                    </div>
                </DooFormItem>
                <template v-if="form.doopush === 'custom'">
                    <DooFormItem :label="$L('App ID')">
                        <DooInput v-model="form.doopush_app_id" :maxlength="255" />
                    </DooFormItem>
                    <DooFormItem :label="$L('App Secret')">
                        <DooInput v-model="form.doopush_app_secret" type="password" :maxlength="255" />
                    </DooFormItem>
                    <DooFormItem :label="$L('服务地址')">
                        <DooInput v-model="form.doopush_base_url" :maxlength="255" placeholder="https://doopush.com/api/v1" />
                    </DooFormItem>
                </template>
            </DooForm>

            <template v-if="form && form.doopush !== 'close'">
                <SectionTitle>{{ $L('推送内容') }}</SectionTitle>
                <DooForm :model="form">
                    <DooFormItem :label="$L('内容模式')">
                        <div class="w-full">
                            <DooRadioGroup v-model="form.content_mode">
                                <DooRadio value="full">{{ $L('完整内容') }}</DooRadio>
                                <DooRadio value="privacy">{{ $L('隐私模式') }}</DooRadio>
                                <DooRadio value="custom">{{ $L('自定义格式') }}</DooRadio>
                            </DooRadioGroup>
                            <FormTip v-if="form.content_mode === 'full'">
                                {{ $L('推送消息的发送人、群名称和内容摘要。') }}
                            </FormTip>
                            <FormTip v-else-if="form.content_mode === 'privacy'">
                                {{ $L('仅推送固定提醒，不向第三方推送服务传递发送人、群名称及聊天内容。') }}
                            </FormTip>
                            <FormTip v-else>
                                {{ $L('自定义推送标题和内容模板，仅包含所选变量对应的信息。') }}
                            </FormTip>
                        </div>
                    </DooFormItem>

                    <template v-if="form.content_mode === 'custom'">
                        <DooFormItem :label="$L('可用变量')">
                            <div class="w-full">
                                <div class="flex flex-wrap gap-1.5">
                                    <button
                                        v-for="item in templateVars"
                                        :key="item.token"
                                        type="button"
                                        class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-fill px-2 py-1 text-[12px] leading-4 text-text-2 transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary-text"
                                        @mousedown.prevent="insertToken(item.token)"
                                    >
                                        <span class="font-mono text-text">{{ item.token }}</span>
                                        <span class="text-text-3">{{ item.label }}</span>
                                    </button>
                                </div>
                                <FormTip>{{ $L('点击变量标签可插入到当前输入框。') }}</FormTip>
                            </div>
                        </DooFormItem>

                        <DooFormItem :label="form.custom_group_enable === 'open' ? $L('私聊标题') : $L('推送标题')">
                            <DooInput
                                v-model="form.custom_title"
                                :maxlength="APP_PUSH_MAX_TITLE"
                                show-count
                                placeholder="{app}"
                                @focus="onFieldFocus('custom_title', $event)"
                            />
                        </DooFormItem>
                        <DooFormItem :label="form.custom_group_enable === 'open' ? $L('私聊内容') : $L('推送内容')">
                            <DooInput
                                v-model="form.custom_content"
                                :maxlength="APP_PUSH_MAX_CONTENT"
                                show-count
                                :placeholder="$L('您有一条新消息')"
                                @focus="onFieldFocus('custom_content', $event)"
                            />
                        </DooFormItem>

                        <DooFormItem :label="$L('群聊格式')">
                            <DooRadioGroup v-model="form.custom_group_enable">
                                <DooRadio value="close">{{ $L('与私聊相同') }}</DooRadio>
                                <DooRadio value="open">{{ $L('单独设置') }}</DooRadio>
                            </DooRadioGroup>
                        </DooFormItem>

                        <template v-if="form.custom_group_enable === 'open'">
                            <DooFormItem :label="$L('群聊标题')">
                                <DooInput
                                    v-model="form.custom_group_title"
                                    :maxlength="APP_PUSH_MAX_TITLE"
                                    show-count
                                    placeholder="{group}"
                                    @focus="onFieldFocus('custom_group_title', $event)"
                                />
                            </DooFormItem>
                            <DooFormItem :label="$L('群聊内容')">
                                <DooInput
                                    v-model="form.custom_group_content"
                                    :maxlength="APP_PUSH_MAX_CONTENT"
                                    show-count
                                    placeholder="{sender}: {content}"
                                    @focus="onFieldFocus('custom_group_content', $event)"
                                />
                            </DooFormItem>
                        </template>
                    </template>

                    <DooFormItem v-if="privatePreview && groupPreview" :label="$L('效果预览')">
                        <div class="grid w-full grid-cols-1 gap-2.5 leading-normal sm:grid-cols-2">
                            <div class="flex flex-col justify-center rounded-lg border border-separator bg-surface-2 px-3 py-2.5">
                                <div class="mb-1.5 flex items-center gap-1 text-[11px] leading-4 text-text-3">
                                    <DooIcon :icon="Bell" class="size-3" />
                                    <span>{{ $L('私聊') }}</span>
                                </div>
                                <div class="truncate text-[13px] leading-5 font-semibold text-text">{{ privatePreview.title }}</div>
                                <div class="mt-1 truncate text-[12px] leading-[18px] text-text-2">{{ privatePreview.body }}</div>
                            </div>
                            <div class="flex flex-col justify-center rounded-lg border border-separator bg-surface-2 px-3 py-2.5">
                                <div class="mb-1.5 flex items-center gap-1 text-[11px] leading-4 text-text-3">
                                    <DooIcon :icon="Bell" class="size-3" />
                                    <span>{{ $L('群聊') }}</span>
                                </div>
                                <div class="truncate text-[13px] leading-5 font-semibold text-text">{{ groupPreview.title }}</div>
                                <div class="mt-1 truncate text-[12px] leading-[18px] text-text-2">{{ groupPreview.body }}</div>
                            </div>
                        </div>
                    </DooFormItem>
                </DooForm>
            </template>
        </div>
    </SettingForm>
</template>
