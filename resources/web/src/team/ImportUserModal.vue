<script setup lang="ts">
/**
 * 批量导入用户：下载模板 → 上传 xls / xlsx / csv 预览（错误行标红不可勾选）
 * → 勾选行批量设所属部门、邮箱认证 → 确定导入；有失败时显示结果和失败明细，全部成功直接关闭
 */
import {computed, reactive, ref, watch} from 'vue'
import {CloudUpload, Download, Mail} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {downloadUrl} from '@/app/open'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {dialog} from '@/ui/dialog'
import type {TableColumn, TableRowKey} from '@/ui/table'
import {useUserStore} from '@/user/store'
import DepartmentSelect from './DepartmentSelect.vue'
import {departmentNames, type ImportPreview, type ImportResult, type ImportRow, importUsers, parsePreview, rowImportable} from './import'
import type {TeamDepartmentNode} from './team'

const {departments} = defineProps<{
    departments: TeamDepartmentNode[]
}>()

const emit = defineEmits<{
    /** 至少有一个帐号创建成功 */
    imported: []
}>()

const open = defineModel<boolean>('open', {default: false})
const user = useUserStore()
const uploading = ref(false)
const importing = ref(false)
const changepass = ref(true)
const preview = ref<ImportPreview | null>(null)
const result = ref<ImportResult | null>(null)
const selection = ref<TableRowKey[]>([])
const batchDepartments = ref<number[]>([])
/** 显示明文密码的行号 */
const shownPasswords = reactive(new Set<number>())

const headers = computed(() => ({token: user.token}))
const selectedRows = computed(() => preview.value?.rows.filter(row => selection.value.includes(row.line)) ?? [])

function reset() {
    uploading.value = false
    importing.value = false
    changepass.value = true
    preview.value = null
    result.value = null
    selection.value = []
    batchDepartments.value = []
    shownPasswords.clear()
}

watch(open, value => {
    if (value) {
        reset()
    }
})

const previewColumns = computed<TableColumn<ImportRow>[]>(() => [
    {key: 'line', title: $L('行号'), width: 64, align: 'center'},
    {key: 'email', title: $L('邮箱'), minWidth: 150},
    {key: 'nickname', title: $L('昵称'), width: 90, ellipsis: true, value: row => row.nickname || '-'},
    {key: 'password', title: $L('初始密码'), width: 110},
    {key: 'profession', title: $L('职位'), width: 90, ellipsis: true, value: row => row.profession || '-'},
    {key: 'department', title: $L('部门'), minWidth: 120, ellipsis: true, value: row => departmentNames(row.department, departments)},
    {key: 'status', title: $L('状态'), width: 80, align: 'center'},
    {key: 'reason', title: $L('原因'), minWidth: 120, ellipsis: true, value: row => row.reason || '-'},
])

const failedColumns = computed<TableColumn<ImportResult['failed'][number]>[]>(() => [
    {key: 'line', title: $L('行号'), width: 80},
    {key: 'email', title: $L('邮箱'), minWidth: 160, ellipsis: true, value: row => row.email || '-'},
    {key: 'reason', title: $L('失败原因'), minWidth: 140, ellipsis: true, value: row => row.reason || '-'},
])

function onStart() {
    uploading.value = true
    preview.value = null
    result.value = null
    selection.value = []
    batchDepartments.value = []
    shownPasswords.clear()
}

function onSuccess(response: unknown) {
    uploading.value = false
    try {
        preview.value = parsePreview(response)
    } catch (error) {
        void dialog.error((error as Error).message)
    }
}

function onError() {
    uploading.value = false
    void dialog.error($L('解析失败'))
}

function onFormatError() {
    uploading.value = false
    void dialog.warning($L('仅支持 xls/xlsx/csv 文件'))
}

function togglePassword(line: number) {
    if (!shownPasswords.delete(line)) {
        shownPasswords.add(line)
    }
}

function applyDepartments() {
    for (const row of selectedRows.value) {
        row.department = [...batchDepartments.value]
    }
}

function applyVerity(verity: number) {
    for (const row of selectedRows.value) {
        row.email_verity = verity
    }
}

async function submit() {
    if (!preview.value || preview.value.valid === 0) {
        return
    }
    importing.value = true
    try {
        const data = await importUsers(preview.value.rows, changepass.value)
        if (data.success > 0) {
            emit('imported')
        }
        if (data.failed.length > 0) {
            result.value = data
        } else {
            open.value = false
            void dialog.success($L('成功导入(*)条', data.success))
        }
    } catch (error) {
        alertApiError(error)
    } finally {
        importing.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('批量导入用户')" :width="preview || result ? 900 : 520">
        <p class="mb-3 text-text-3">{{ $L('请按模板填写后上传，列顺序：邮箱、昵称、初始密码、职位(选填)；单次最多导入500条。') }}</p>
        <div class="flex flex-wrap gap-3">
            <DooButton :icon="Download" @click="downloadUrl(apiUrl('users/import/template'))">{{ $L('下载模板') }}</DooButton>
            <DooUpload
                :action="apiUrl('users/import/preview')"
                :headers="headers"
                accept=".xls,.xlsx,.csv"
                :format="['xls', 'xlsx', 'csv']"
                @start="onStart"
                @success="onSuccess"
                @error="onError"
                @format-error="onFormatError"
            >
                <DooButton type="primary" :icon="CloudUpload" :loading="uploading">{{ preview ? $L('重新选择文件') : $L('上传文件') }}</DooButton>
            </DooUpload>
        </div>

        <div v-if="preview && !result" class="mt-4 space-y-3">
            <DooAlert :type="preview.valid > 0 ? 'success' : 'danger'">
                {{ $L('共(*)条 · 可导入(*)条 · 错误(*)条', preview.total, preview.valid, preview.invalid) }}
            </DooAlert>
            <DooTable
                v-model:selection="selection"
                :columns="previewColumns"
                :data="preview.rows"
                row-key="line"
                selectable
                :row-disabled="row => !rowImportable(row)"
                :row-class="row => rowImportable(row) ? '' : 'text-danger'"
                size="small"
                :max-height="320"
            >
                <template #cell-email="{row}">
                    <div class="flex min-w-0 items-center gap-1.5">
                        <span class="min-w-0 truncate">{{ row.email || '-' }}</span>
                        <DooIcon v-if="row.email_verity && rowImportable(row)" v-tooltip="$L('已邮箱认证')" :icon="Mail" class="shrink-0 text-[16px] text-primary" />
                    </div>
                </template>
                <template #cell-password="{row}">
                    <button v-tooltip="$L('点击查看明文')" type="button" class="max-w-full cursor-pointer truncate" @click="togglePassword(row.line)">
                        {{ shownPasswords.has(row.line) ? row.password : '••••••' }}
                    </button>
                </template>
                <template #cell-status="{row}">
                    <DooTag :type="rowImportable(row) ? 'success' : 'danger'" size="small">{{ rowImportable(row) ? $L('可导入') : $L('错误') }}</DooTag>
                </template>
            </DooTable>
            <div class="flex flex-wrap items-start gap-3">
                <span class="w-16 shrink-0 leading-8 text-text-2">{{ $L('所属部门') }}</span>
                <DepartmentSelect v-model="batchDepartments" class="min-w-60 flex-1" :departments="departments" :placeholder="$L('选择部门')" :disabled="selection.length === 0" />
                <DooButton :type="selection.length > 0 ? 'primary' : 'default'" :disabled="selection.length === 0" @click="applyDepartments">
                    {{ $L('设置部门到选中(*)项', selection.length) }}
                </DooButton>
            </div>
            <div class="flex flex-wrap items-center gap-3">
                <span class="w-16 shrink-0 text-text-2">{{ $L('邮箱认证') }}</span>
                <DooButton :type="selection.length > 0 ? 'primary' : 'default'" :disabled="selection.length === 0" @click="applyVerity(1)">
                    {{ $L('标记选中(*)项为已认证', selection.length) }}
                </DooButton>
                <DooButton :type="selection.length > 0 ? 'primary' : 'default'" :disabled="selection.length === 0" @click="applyVerity(0)">
                    {{ $L('标记选中(*)项为未认证', selection.length) }}
                </DooButton>
            </div>
            <DooCheckbox v-model="changepass">{{ $L('员工首次登录需修改密码') }}</DooCheckbox>
        </div>

        <div v-if="result" class="mt-4 space-y-3">
            <DooAlert :type="result.failed.length > 0 ? 'warning' : 'success'">
                {{ $L('导入结果：共(*)条，成功(*)条，失败(*)条', result.total, result.success, result.failed.length) }}
            </DooAlert>
            <DooTable :columns="failedColumns" :data="result.failed" row-key="line" size="small" :max-height="260" />
        </div>

        <template #footer>
            <DooButton @click="open = false">{{ $L('关闭') }}</DooButton>
            <DooButton v-if="preview && !result" type="primary" :loading="importing" :disabled="preview.valid === 0" @click="submit">
                {{ $L('确定导入(*)条', preview.valid) }}
            </DooButton>
        </template>
    </DooModal>
</template>
