<script setup lang="ts">
/**
 * 系统设置 · 基础设置：系统名称、登录页 Logo、仪表盘欢迎词
 */
import {$L} from '@/i18n'
import ImageUpload from '@/upload/ImageUpload.vue'
import FormTip from './FormTip.vue'
import type {SystemForm} from './system-setting'

const form = defineModel<SystemForm>({required: true})
</script>

<template>
    <DooForm :model="form">
        <DooFormItem :label="$L('系统别名')">
            <div class="w-full max-w-[460px]">
                <DooInput v-model="form.system_alias" />
                <FormTip>{{ $L('用于网页标题、邮件发送，以及 Web 端和客户端登录页的欢迎语。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('登录页 Logo')">
            <div>
                <ImageUpload v-model="form.login_logo" :width="512" :height="512" whcut="percentage" />
                <FormTip>{{ $L('用于 Web 端和客户端登录页，未设置时使用默认 Logo。') }}</FormTip>
            </div>
        </DooFormItem>
        <DooFormItem :label="$L('欢迎词')">
            <div class="w-full max-w-[460px]">
                <DooInput v-model="form.system_welcome" :placeholder="$L('欢迎您，(*)', '{username}')" />
                <FormTip>{{ $L('仪表盘欢迎词，(*)代表用户昵称', '{username}') }}</FormTip>
            </div>
        </DooFormItem>
    </DooForm>
</template>
