<script setup lang="ts">
/**
 * 新建 / 修改部门：名称、上级部门、负责人（单选）、部门管理员（最多 20 人，负责人不可选）
 * 新建时多一段群组设置：创建部门群，或远程搜索个人群转为部门群
 * 保存后部门管理员的增减逐个提交，有失败时弹第一条原因
 */
import {computed, ref, watch} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import FormTip from '@/setting/system/FormTip.vue'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import UserSelect from '@/user/select/UserSelect.vue'
import type {SelectKey} from '@/user/select/items'
import {type DepartmentForm, departmentForm, type DialogGroupOption, MAX_DEPUTIES, parentDisabled, saveDepartment, searchUserGroups, type TeamDepartment, type TeamDepartmentNode} from './team'

const {departments, source} = defineProps<{
    departments: TeamDepartmentNode[]
    /** 修改时为部门；新建时可只带 parent_id */
    source: Partial<TeamDepartment>
}>()

const emit = defineEmits<{
    saved: []
}>()

const open = defineModel<boolean>('open', {default: false})
const form = ref<DepartmentForm>(departmentForm())
const loading = ref(false)
const groups = ref<DialogGroupOption[]>([])
const searching = ref(false)

const editing = computed(() => form.value.id > 0)
const ownerChanged = computed(() => {
    const prev = source.owner_userid ?? 0
    const next = form.value.owner_userid[0] ?? 0
    return editing.value && prev > 0 && next !== prev && !form.value.deputy_userids.includes(prev)
})
const deputiesRemoved = computed(() => {
    if (!editing.value) {
        return false
    }
    const nextOwner = form.value.owner_userid[0] ?? 0
    return (source.deputy_userids ?? []).some(id => id !== nextOwner && !form.value.deputy_userids.includes(id))
})

watch(open, value => {
    if (value) {
        form.value = departmentForm(source)
        groups.value = []
    }
})

const toIds = (keys: SelectKey[]) => keys.map(Number)

function onOwnerChange(keys: SelectKey[]) {
    const ids = toIds(keys)
    form.value.owner_userid = ids
    const nextOwner = ids[0] ?? 0
    if (nextOwner > 0 && form.value.deputy_userids.includes(nextOwner)) {
        form.value.deputy_userids = form.value.deputy_userids.filter(id => id !== nextOwner)
    }
}

async function searchGroups(key: string) {
    if (!key) {
        groups.value = []
        return
    }
    searching.value = true
    try {
        groups.value = await searchUserGroups(key)
    } catch (error) {
        console.warn('[team]', error)
    } finally {
        searching.value = false
    }
}

async function submit() {
    loading.value = true
    try {
        const prevOwner = source.owner_userid ?? 0
        const payload = prevOwner > 0 && form.value.deputy_userids.includes(prevOwner)
            ? {...form.value, keep_old_owner: true}
            : form.value
        const {msg, errors} = await saveDepartment(payload, editing.value ? source.deputy_userids ?? [] : [])
        toast.success(msg)
        if (errors.length > 0) {
            void dialog.error(errors[0]!)
        }
        open.value = false
        emit('saved')
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="editing ? $L('修改部门') : $L('新建部门')">
        <DooForm :model="form" @submit="submit">
            <DooFormItem :label="$L('部门名称')">
                <DooInput v-model="form.name" :placeholder="$L('请输入部门名称')" />
            </DooFormItem>
            <DooFormItem :label="$L('上级部门')">
                <DooSelect v-model="form.parent_id" :placeholder="$L('请选择上级部门')">
                    <DooOption :value="0">{{ $L('默认部门') }}</DooOption>
                    <DooOption v-for="item in departments" :key="item.id" :value="item.id" :label="item.label" :disabled="parentDisabled(item, form.id)">
                        <span :style="{paddingLeft: `${(item.depth + 1) * 18}px`}">{{ item.name }}</span>
                    </DooOption>
                </DooSelect>
            </DooFormItem>
            <DooFormItem :label="$L('部门负责人')">
                <div class="w-full">
                    <UserSelect :model-value="form.owner_userid" :multiple-max="1" :title="$L('请选择部门负责人')" @update:model-value="onOwnerChange" />
                    <DooCheckbox v-if="ownerChanged" v-model="form.keep_old_owner" class="mt-2">{{ $L('保留原负责人为部门普通成员（不退出部门群）') }}</DooCheckbox>
                </div>
            </DooFormItem>
            <DooFormItem :label="$L('部门管理员')">
                <div class="w-full">
                    <UserSelect
                        :model-value="form.deputy_userids"
                        :multiple-max="MAX_DEPUTIES"
                        :disabled-choice="form.owner_userid"
                        :title="$L('请选择部门管理员')"
                        @update:model-value="form.deputy_userids = toIds($event)"
                    />
                    <FormTip>{{ $L('部门管理员享有部门群的群管理员权限') }}</FormTip>
                    <DooCheckbox v-if="deputiesRemoved" v-model="form.keep_removed_deputies" class="mt-2">{{ $L('保留被移除管理员为部门普通成员（不退出部门群）') }}</DooCheckbox>
                </div>
            </DooFormItem>
            <template v-if="!editing">
                <DooDivider>{{ $L('群组设置') }}</DooDivider>
                <DooFormItem :label="$L('部门群聊')">
                    <DooRadioGroup v-model="form.dialog_group">
                        <DooRadio value="new">{{ $L('创建部门群') }}</DooRadio>
                        <DooRadio value="use">{{ $L('使用现有群') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
                <DooFormItem v-if="form.dialog_group === 'use'" :label="$L('选择群组')">
                    <div class="w-full">
                        <DooSelect v-model="form.dialog_useid" filterable :remote-method="searchGroups" :loading="searching" :placeholder="$L('输入关键词搜索群')">
                            <DooOption v-for="item in groups" :key="item.id" :value="item.id" :label="item.name">
                                <div class="flex w-full min-w-0 items-center gap-3">
                                    <span class="min-w-0 flex-1 truncate">{{ item.name }}</span>
                                    <span class="shrink-0 text-[12px] text-text-3">ID: {{ item.id }}</span>
                                    <UserAvatar :userid="item.owner_id" :size="20" />
                                </div>
                            </DooOption>
                        </DooSelect>
                        <FormTip>{{ $L('仅支持选择个人群转为部门群') }}</FormTip>
                    </div>
                </DooFormItem>
            </template>
        </DooForm>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ editing ? $L('保存') : $L('新建') }}</DooButton>
        </template>
    </DooModal>
</template>
