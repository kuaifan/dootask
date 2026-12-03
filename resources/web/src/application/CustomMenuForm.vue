<script setup lang="ts">
/** 自定义应用菜单的一项表单（直接改传入的草稿） */
import {$L} from '@/i18n'
import type {CustomMenuDraft} from './custom-menus'

const draft = defineModel<CustomMenuDraft>({required: true})
</script>

<template>
    <DooForm label-position="top">
        <div class="grid gap-x-4 sm:grid-cols-2">
            <DooFormItem :label="$L('应用 ID')" required>
                <DooInput v-model.trim="draft.id" placeholder="custom-okr" />
            </DooFormItem>
            <DooFormItem :label="$L('应用名称')">
                <DooInput v-model.trim="draft.name" placeholder="OKR" />
            </DooFormItem>
        </div>
        <DooFormItem :label="$L('菜单标题')" required>
            <DooInput v-model.trim="draft.menu.label" placeholder="OKR" />
        </DooFormItem>
        <div class="grid gap-x-4 sm:grid-cols-2">
            <DooFormItem :label="$L('菜单位置')">
                <DooSelect v-model="draft.menu.location">
                    <DooOption value="application">{{ $L('应用中心 - 常用') }}</DooOption>
                    <DooOption value="application/admin">{{ $L('应用中心 - 管理') }}</DooOption>
                    <DooOption value="main/menu">{{ $L('主导航') }}</DooOption>
                </DooSelect>
            </DooFormItem>
            <DooFormItem :label="$L('可见范围')">
                <DooSelect v-model="draft.menu.visible_to">
                    <DooOption value="admin">{{ $L('仅管理员') }}</DooOption>
                    <DooOption value="all">{{ $L('所有成员') }}</DooOption>
                </DooSelect>
            </DooFormItem>
        </div>
        <DooFormItem :label="$L('图标地址')">
            <DooInput v-model.trim="draft.menu.icon" placeholder="https://example.com/icon.png" />
        </DooFormItem>
        <DooFormItem :label="$L('菜单 URL')" required>
            <DooInput v-model.trim="draft.menu.url" placeholder="https://example.com/app?theme={system_theme}&lang={system_lang}" />
        </DooFormItem>
        <div class="grid gap-x-4 sm:grid-cols-2">
            <DooFormItem :label="$L('打开方式')">
                <DooSelect v-model="draft.menu.presentation" :disabled="draft.menu.external">
                    <DooOption value="page">{{ $L('整页') }}</DooOption>
                    <DooOption value="window">{{ $L('窗口') }}</DooOption>
                </DooSelect>
            </DooFormItem>
        </div>
        <template v-if="draft.menu.presentation === 'window' && !draft.menu.external">
            <div class="grid gap-x-4 sm:grid-cols-2">
                <DooFormItem :label="$L('窗口宽度')">
                    <DooInputNumber :model-value="draft.menu.window.width" :min="200" :max="4000" @update:model-value="draft.menu.window.width = $event ?? 420">
                        <template #append>px</template>
                    </DooInputNumber>
                </DooFormItem>
                <DooFormItem :label="$L('窗口高度')">
                    <DooInputNumber :model-value="draft.menu.window.height" :min="200" :max="4000" @update:model-value="draft.menu.window.height = $event ?? 640">
                        <template #append>px</template>
                    </DooInputNumber>
                </DooFormItem>
            </div>
            <div class="mb-4 flex flex-wrap gap-x-6 gap-y-2">
                <DooCheckbox v-model="draft.menu.window.mask">{{ $L('显示遮罩') }}</DooCheckbox>
                <DooCheckbox v-model="draft.menu.window.mask_closable" :disabled="!draft.menu.window.mask">{{ $L('点击遮罩关闭') }}</DooCheckbox>
                <DooCheckbox v-model="draft.menu.window.draggable">{{ $L('允许拖动位置') }}</DooCheckbox>
                <DooCheckbox v-model="draft.menu.window.resizable">{{ $L('允许调整大小') }}</DooCheckbox>
            </div>
        </template>
        <div class="grid gap-x-4 sm:grid-cols-2">
            <DooFormItem :label="$L('加载底色（浅色主题）')">
                <DooInput v-model.trim="draft.menu.background_light" placeholder="white" />
            </DooFormItem>
            <DooFormItem :label="$L('加载底色（深色主题）')">
                <DooInput v-model.trim="draft.menu.background_dark" placeholder="black" />
            </DooFormItem>
        </div>
        <div class="flex flex-wrap gap-x-6 gap-y-2">
            <DooCheckbox v-model="draft.menu.external">{{ $L('在新标签或独立窗口打开') }}</DooCheckbox>
            <DooCheckbox :model-value="draft.menu.chrome === 'immersive'" :disabled="draft.menu.external" @update:model-value="draft.menu.chrome = $event ? 'immersive' : 'default'">{{ $L('沉浸式（页面自带顶栏，不显示标题栏）') }}</DooCheckbox>
            <DooCheckbox v-model="draft.menu.popout" :disabled="draft.menu.external">{{ $L('允许新窗口打开') }}</DooCheckbox>
        </div>
    </DooForm>
</template>
