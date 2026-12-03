<script setup lang="ts">
/**
 * 系统设置 · 文件与存储的上传与媒体处理：图片优化与压缩质量、保存网络图片、上传限制、视频转换 / 压缩
 * 打包权限与 WebDAV 另存，见 FilePermissionSetting.vue
 */
import {$L} from '@/i18n'
import FormTip from './FormTip.vue'
import SectionTitle from './SectionTitle.vue'
import type {SystemForm} from './system-setting'

const form = defineModel<SystemForm>({required: true})
</script>

<template>
    <div>
        <SectionTitle>{{ $L('上传与媒体处理') }}</SectionTitle>
        <DooForm :model="form">
            <DooFormItem :label="$L('图片优化')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.image_compress">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip>{{ $L('数码相机4M的图片，优化后仅有700KB左右，而且肉眼基本看不出区别。') }}</FormTip>
                </div>
            </DooFormItem>
            <DooFormItem v-if="form.image_compress === 'open'" :label="$L('压缩质量')">
                <div class="w-full">
                    <DooInputNumber v-model="form.image_quality" class="w-40" :min="0" :max="100" :precision="0" placeholder="90" />
                    <FormTip>{{ $L('取值范围：0-100，建议：90') }}</FormTip>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('保存网络图片')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.image_save_local">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip>{{ $L('是否将消息中的网络图片保存到本地服务器。') }}</FormTip>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('文件上传限制')">
                <div class="w-full">
                    <DooInputNumber v-model="form.file_upload_limit" class="w-56" :min="1" :precision="0" placeholder="1024">
                        <template #append>MB</template>
                    </DooInputNumber>
                    <FormTip>{{ $L('包含消息发送的文件') }}</FormTip>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('视频转换')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.convert_video">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip v-if="form.convert_video === 'open'">{{ $L('将MOV、WEBM格式的视频转换为MP4格式。') }}</FormTip>
                    <FormTip v-else>{{ $L('关闭视频格式转换功能。') }}</FormTip>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('视频压缩')">
                <div class="w-full">
                    <DooRadioGroup v-model="form.compress_video">
                        <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                        <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                    </DooRadioGroup>
                    <FormTip v-if="form.compress_video === 'open'">{{ $L('对MP4格式的视频进行压缩处理。') }}</FormTip>
                    <FormTip v-else>{{ $L('关闭视频压缩功能。') }}</FormTip>
                </div>
            </DooFormItem>
        </DooForm>
    </div>
</template>
