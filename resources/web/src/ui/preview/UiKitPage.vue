<script setup lang="ts">
/**
 * Doo 组件库预览页（/manage/ui-kit，不进菜单）：逐个对照旧界面验收外观与交互
 * 只给开发验收用，文字不走翻译
 */
import {computed, ref} from 'vue'
import {Copy, Download, Flag, Moon, Pencil, Search, Share2, Star, Sun, Trash2, Upload, User} from 'lucide-vue-next'
import {dialog} from '../dialog'
import {notice, toast} from '../toast'
import type {DropdownEntry, DropdownOption} from '../dropdown'
import type {ButtonSize, ButtonType} from '../button'
import type {FormRules} from '../form'
import {COLOR_PRESETS} from '../color'
import type {DateModel, DateShortcut} from '../date'
import type {TableColumn, TableRowKey, TableSort} from '../table'
import type {UploadItem} from '@/utils/upload'
import DooForm from '../DooForm.vue'
import DooDropdown from '../DooDropdown.vue'
import {setThemeMode, themeName} from '@/system/theme'

const dark = computed(() => themeName.value === 'dark')
function toggleTheme() {
    setThemeMode(dark.value ? 'light' : 'dark')
}

const types: ButtonType[] = ['default', 'primary', 'danger', 'warning', 'text', 'dashed']
const sizes: ButtonSize[] = ['small', 'default', 'large']
const loading = ref(false)

const text = ref('')
const search = ref('')
const note = ref('')
const count = ref<string | number>('')

const modalOpen = ref(false)
const modalTopOpen = ref(false)
const modalNestedOpen = ref(false)
const modalManyOpen = ref(false)

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function confirmDelete() {
    const ok = await dialog.confirm({
        title: '删除任务',
        content: '确定要删除任务「<b>首页改版</b>」吗？<br>删除后无法恢复。',
        okType: 'danger',
        okText: '删除',
        onOk: () => wait(1000),
    })
    toast.info(ok ? '已删除' : '已取消')
}

function confirmExtra() {
    void dialog.confirm({
        title: '内容未保存',
        content: '离开前要保存修改吗？',
        okText: '保存',
        extraText: '不保存',
        onExtra: () => toast.info('不保存'),
    })
}

function confirmReject() {
    void dialog.confirm({
        content: '确定后会返回一个错误，对话框留着',
        onOk: () => wait(600).then(() => Promise.reject(new Error('提交失败'))),
    })
}

async function confirmCheckboxDanger() {
    let deleteData = false
    const ok = await dialog.confirm({
        title: '卸载应用',
        content: '确定要卸载「<b>CRM 客户管理</b>」吗？',
        okType: 'danger',
        okText: '卸载',
        checkbox: {
            label: '同时删除应用数据',
            tip: '勾选后将永久清空该应用的数据卷，无法恢复。',
            danger: true,
        },
        onOk: async checked => {
            deleteData = checked
            await wait(600)
        },
    })
    toast.info(ok ? (deleteData ? '已卸载并删除数据' : '已卸载（保留数据）') : '已取消')
}

async function confirmCheckboxDefault() {
    let remember = false
    const ok = await dialog.confirm({
        title: '同步成员变更',
        content: '检测到部门结构有更新，是否立即同步到所有关联项目？',
        okText: '同步',
        checkbox: {
            label: '同步完成后发送通知提醒',
            tip: '将向受影响的负责人发送一条站内提醒',
            checked: true,
        },
        onOk: checked => {
            remember = checked
        },
    })
    toast.info(ok ? (remember ? '已同步并发送通知' : '已同步（静默）') : '已取消')
}

function confirmMultiline() {
    void dialog.confirm({
        title: '升级注意事项',
        content: 'v1.11.0\n本次升级包含数据库结构变更，请先做好备份。\n\nv1.10.0\n升级后需要重新配置部分插件权限。',
        okType: 'warning',
        okText: '继续升级',
    })
}

async function inputName() {
    const value = await dialog.input({
        title: '重命名',
        value: '首页改版',
        placeholder: '请输入名称',
        maxlength: 30,
        autofocus: true,
        onOk: value => value.trim() ? undefined : '名称不能为空',
    })
    if (value !== null) {
        toast.success(`已改名为 ${value}`)
    }
}

function inputMultiline() {
    void dialog.input({title: '备注', placeholder: '写点什么…', multiline: true, maxlength: 200})
}

function undoToast() {
    toast.success('已归档', {label: '撤销', onClick: () => toast.info('已撤销')})
}

const menuItems: DropdownEntry[] = [
    {label: '编辑', icon: Pencil, command: 'edit'},
    {label: '复制链接', icon: Copy, command: 'copy', hint: '⌘C'},
    {label: '分享', icon: Share2, children: [
        {label: '发送给成员', command: 'share-user'},
        {label: '发送到群组', command: 'share-group'},
        {label: '更多', children: [{label: '二维码', command: 'qrcode'}, {label: '导出图片', command: 'image'}]},
    ]},
    {label: '下载', icon: Download, command: 'download', disabled: true},
    {group: '标记颜色', divided: true},
    {label: '红色', color: 'var(--color-danger)', command: 'red'},
    {label: '绿色', color: 'var(--color-success)', command: 'green', checked: true},
    {label: '删除', icon: Trash2, danger: true, divided: true, command: 'delete'},
]

const checkedIds = ref(new Set(['me']))
const checkItems = ref<DropdownEntry[]>([])
function updateCheckItems() {
    checkItems.value = [
        {label: '我负责的', command: 'me', checked: checkedIds.value.has('me')},
        {label: '我参与的', command: 'join', checked: checkedIds.value.has('join')},
        {label: '已完成', command: 'done', checked: checkedIds.value.has('done')},
    ]
}
updateCheckItems()
function toggleCheck(command: DropdownOption['command']) {
    const id = String(command)
    if (checkedIds.value.has(id)) {
        checkedIds.value.delete(id)
    } else {
        checkedIds.value.add(id)
    }
    updateCheckItems()
}

const longItems: DropdownEntry[] = Array.from({length: 30}, (_, i) => ({label: `第 ${i + 1} 项`, command: i}))

const contextMenu = ref<InstanceType<typeof DooDropdown>>()
function onCommand(command: DropdownOption['command'], item: DropdownOption) {
    toast.info(`${item.label}（${String(command)}）`)
}

function onConfirmPopover() {
    return wait(800).then(() => toast.success('已删除'))
}

const agree = ref(true)
const flag = ref(1)
const fruits = ref<(string | number)[]>(['apple'])
const allFruits = ['apple', 'banana', 'cherry']
const halfChecked = ref(false)
const mode = ref<string | number>('open')
const segment = ref<string | number>('list')
const enabled = ref(true)
const amount = ref<number | null>(5)
const price = ref<number | null>(9.9)
const volume = ref(40)
const volumeCommitted = ref(40)
const sheetOpen = ref(false)

const single = ref<string | number>('')
const multiple = ref<(string | number)[]>(['task'])
const grouped = ref<string | number>('')
const filtered = ref<string | number>('')
const remoteValue = ref<string | number>('')
const remoteLoading = ref(false)
const remoteList = ref<string[]>([])
const kinds = [
    {value: 'task', label: '任务'},
    {value: 'project', label: '项目'},
    {value: 'file', label: '文件'},
    {value: 'dialog', label: '对话'},
    {value: 'report', label: '汇报'},
]
function remoteSearch(key: string) {
    remoteLoading.value = true
    void wait(500).then(() => {
        remoteList.value = key ? Array.from({length: 5}, (_, i) => `${key} 结果 ${i + 1}`) : []
        remoteLoading.value = false
    })
}

const form = ref<InstanceType<typeof DooForm>>()
const formData = ref({name: '', email: '', type: '' as string | number, days: null as number | null, notify: true})
const formRules: FormRules = {
    name: [{required: true, message: '请输入名称'}, {min: 2, max: 20, message: '名称 2–20 个字'}],
    email: {type: 'email', message: '邮箱格式不对', trigger: 'blur'},
    type: {required: true, message: '请选择类型'},
    days: {validator: value => value === null || (value as number) <= 30 || '最多 30 天'},
}
const day = ref<DateModel>('')
const dayText = ref<DateModel>('2026-11-15')
const dateTime = ref<DateModel>('')
const dayRange = ref<DateModel>([])
const timeRange = ref<DateModel>([])
const customOpen = ref(false)
const customRange = ref<DateModel>([])
const time = ref<string | string[]>('8:30')
const timeSpan = ref<string | string[]>([])
const DAY = 86400000
const shortcuts: DateShortcut[] = [
    {text: '今天', value: () => [new Date(), new Date()]},
    {text: '最近 7 天', value: () => [new Date(Date.now() - 6 * DAY), new Date()]},
    {text: '最近 30 天', value: () => [new Date(Date.now() - 29 * DAY), new Date()]},
]
const dateLabel = (value: DateModel) => Array.isArray(value) ? value.map(item => String(item)).join(' ~ ') || '（空）' : String(value || '（空）')

const color = ref(COLOR_PRESETS[0]!)
const uploads = ref<UploadItem[]>([])
function onUploadStart(item: UploadItem) {
    uploads.value.unshift(item)
}

const alertVisible = ref(true)
const avatarBroken = ref('/images/not-exist.png')
const progress = ref(45)
const collapseOne = ref<string | number | (string | number)[]>('base')
const collapseMany = ref<string | number | (string | number)[]>(['a'])
const tab = ref<string | number | undefined>('all')
const extraTab = ref(false)
const page = ref(3)
const pageSize = ref(10)
const simplePage = ref(1)

interface FileRow {
    id: number
    name: string
    desc: string
    size: number
    date: string
}
const tableRows: FileRow[] = Array.from({length: 8}, (_, i) => ({
    id: i + 1,
    name: ['设计稿', '需求文档', '周报', '会议纪要', '接口说明', '测试用例', '发布记录', '预算表'][i]!,
    desc: '这是一段比较长的说明文字，用来演示单行省略的效果，超出列宽的部分显示省略号',
    size: [1200, 34, 560, 88, 4096, 12, 230, 999][i]!,
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
}))
const tableColumns: TableColumn<FileRow>[] = [
    {key: 'id', title: 'ID', width: 64, sortable: true},
    {key: 'name', title: '名称', minWidth: 120, sortable: true, resizable: true},
    {key: 'desc', title: '说明（单行省略）', ellipsis: true, minWidth: 160},
    {key: 'size', title: '大小', align: 'right', sortable: true, resizable: true},
    {key: 'actions', title: '操作', align: 'center'},
]
const smallColumns: TableColumn<FileRow>[] = [
    {key: 'date', title: '日期'},
    {key: 'name', title: '名称'},
]
const tableSelection = ref<TableRowKey[]>([2])
const tableSort = ref<TableSort | null>({key: 'size', order: 'desc'})
const tableCurrent = ref<TableRowKey | null>(null)
const tableLoading = ref(true)
const selectedNames = (keys: TableRowKey[]) => tableRows.filter(row => keys.includes(row.id)).map(row => row.name).join('、') || '无'

async function submitForm() {
    if (await form.value?.validate()) {
        toast.success('校验通过')
    }
}
</script>

<template>
    <div class="min-h-dvh bg-bg pt-(--safe-top) pb-(--safe-bottom) text-text">
        <div class="mx-auto max-w-[960px] space-y-8 px-6 py-8 narrow:px-4">
            <div class="flex items-center justify-between">
                <h1 class="text-[22px] font-semibold">Doo 组件库</h1>
                <DooButton :icon="dark ? Sun : Moon" @click="toggleTheme">{{ dark ? '浅色' : '深色' }}</DooButton>
            </div>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">按钮</h2>
                <div v-for="size in sizes" :key="size" class="flex flex-wrap items-center gap-2">
                    <DooButton v-for="type in types" :key="type" :type="type" :size="size">{{ type }}</DooButton>
                    <DooButton :size="size" type="primary" plain>plain</DooButton>
                    <DooButton :size="size" :icon="Search" circle />
                    <DooButton :size="size" disabled>禁用</DooButton>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <DooButton type="primary" :loading="loading" @click="loading = !loading">点我加载</DooButton>
                    <DooButton :icon="Star">带图标</DooButton>
                    <DooButtonGroup>
                        <DooButton>左</DooButton>
                        <DooButton>中</DooButton>
                        <DooButton>右</DooButton>
                    </DooButtonGroup>
                    <DooButtonGroup size="small">
                        <DooButton type="primary">小组</DooButton>
                        <DooButton type="primary">按钮</DooButton>
                    </DooButtonGroup>
                </div>
                <DooButton type="primary" block>撑满</DooButton>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">输入框</h2>
                <div class="grid max-w-[480px] gap-3">
                    <DooInput v-model="text" placeholder="普通输入框" clearable />
                    <DooInput v-model="search" placeholder="搜索" size="small">
                        <template #prefix><DooIcon :icon="Search" /></template>
                    </DooInput>
                    <DooInput v-model="text" placeholder="大号 + 前后缀" size="large">
                        <template #prepend>https://</template>
                        <template #append>.com</template>
                    </DooInput>
                    <DooInput v-model="count" placeholder="限 20 字" :maxlength="20" show-count />
                    <DooInput v-model="note" type="textarea" placeholder="多行，自动增高 2–5 行" :autosize="{minRows: 2, maxRows: 5}" :maxlength="200" show-count />
                    <DooInput model-value="不可编辑" disabled />
                    <DooInput v-model="text" placeholder="无边框" plain />
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">弹窗</h2>
                <div class="flex flex-wrap gap-2">
                    <DooButton @click="modalOpen = true">普通弹窗</DooButton>
                    <DooButton @click="modalTopOpen = true">靠上 + 不可关</DooButton>
                    <DooButton @click="modalManyOpen = true">三个按钮</DooButton>
                </div>
                <DooModal v-model:open="modalOpen" title="编辑项目">
                    <div class="space-y-3">
                        <p class="text-text-2">弹窗内容。可以再打开一层，遮罩不会越叠越深。</p>
                        <DooInput v-model="text" placeholder="项目名称" />
                        <DooButton @click="modalNestedOpen = true">再开一层</DooButton>
                    </div>
                    <template #footer>
                        <DooButton @click="modalOpen = false">取消</DooButton>
                        <DooButton type="primary" @click="modalOpen = false">保存</DooButton>
                    </template>
                </DooModal>
                <DooModal v-model:open="modalNestedOpen" title="第二层" :width="420">
                    <p class="text-text-2">按 Esc / 返回只关这一层。</p>
                    <DooButton class="mt-3" @click="confirmDelete">弹对话框</DooButton>
                </DooModal>
                <DooModal v-model:open="modalTopOpen" title="不可关闭" placement="top" :closable="false">
                    <p class="text-text-2">点遮罩、按 Esc 会抖一下；只能点按钮关。</p>
                    <template #footer>
                        <DooButton type="primary" @click="modalTopOpen = false">知道了</DooButton>
                    </template>
                </DooModal>
                <DooModal v-model:open="modalManyOpen" title="三个按钮" mask-closable>
                    <p class="text-text-2">窄屏下三个及以上按钮竖排，次要按钮只留文字。</p>
                    <template #footer>
                        <DooButton @click="modalManyOpen = false">取消</DooButton>
                        <DooButton @click="modalManyOpen = false">不保存</DooButton>
                        <DooButton type="primary" @click="modalManyOpen = false">保存</DooButton>
                    </template>
                </DooModal>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">对话框</h2>
                <div class="flex flex-wrap gap-2">
                    <DooButton @click="confirmDelete">删除确认（等 1 秒）</DooButton>
                    <DooButton @click="confirmCheckboxDanger">带复选框（警示）</DooButton>
                    <DooButton @click="confirmCheckboxDefault">带复选框（默认勾选）</DooButton>
                    <DooButton @click="confirmMultiline">多行纯文本（warning）</DooButton>
                    <DooButton @click="confirmExtra">三个按钮</DooButton>
                    <DooButton @click="confirmReject">确定失败</DooButton>
                    <DooButton @click="dialog.info({content: '这是一条说明'})">info</DooButton>
                    <DooButton @click="dialog.success({title: '成功', content: '保存成功'})">success</DooButton>
                    <DooButton @click="dialog.warning({content: '注意，这个操作会影响所有成员'})">warning</DooButton>
                    <DooButton @click="dialog.error({title: '出错了', content: '网络异常，请稍后重试。'})">error</DooButton>
                    <DooButton @click="inputName">输入框</DooButton>
                    <DooButton @click="inputMultiline">多行输入</DooButton>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">轻提示 / 通知</h2>
                <div class="flex flex-wrap gap-2">
                    <DooButton @click="toast.success('保存成功')">success</DooButton>
                    <DooButton @click="toast.info('已复制')">info</DooButton>
                    <DooButton @click="toast.warning('请先选择成员')">warning</DooButton>
                    <DooButton @click="toast.error('网络异常，请稍后重试。')">error</DooButton>
                    <DooButton @click="undoToast">带撤销</DooButton>
                    <DooButton @click="notice.success({title: '导出完成', desc: '文件已保存到下载目录'})">通知</DooButton>
                    <DooButton @click="notice.error('上传失败')">错误通知</DooButton>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">气泡</h2>
                <div class="flex flex-wrap gap-2">
                    <DooPopover placement="bottom-start" :width="260">
                        <DooButton>点击</DooButton>
                        <template #content>
                            <div class="space-y-2 p-3">
                                <div class="font-medium">筛选</div>
                                <DooInput v-model="search" size="small" placeholder="关键词" />
                            </div>
                        </template>
                    </DooPopover>
                    <DooPopover trigger="hover" placement="top">
                        <DooButton>悬停</DooButton>
                        <template #content>
                            <div class="flex items-center gap-2 p-3"><DooIcon :icon="User" /> 张三 · 产品部</div>
                        </template>
                    </DooPopover>
                    <DooPopover confirm danger title="确定要删除吗？" desc="删除后无法恢复" ok-text="删除" @confirm="onConfirmPopover">
                        <DooButton type="danger" plain>删除确认</DooButton>
                    </DooPopover>
                    <DooPopover confirm title="确定归档这个项目吗？">
                        <DooButton>普通确认</DooButton>
                    </DooPopover>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">下拉菜单</h2>
                <div class="flex flex-wrap items-center gap-2">
                    <DooDropdown :items="menuItems" @command="onCommand">
                        <DooButton>点击（含子菜单）</DooButton>
                    </DooDropdown>
                    <DooDropdown :items="menuItems" trigger="hover" @command="onCommand">
                        <DooButton>悬停</DooButton>
                    </DooDropdown>
                    <DooDropdown :items="checkItems" :hide-on-select="false" @command="toggleCheck">
                        <DooButton>多选不收起</DooButton>
                    </DooDropdown>
                    <DooDropdown :items="longItems" :max-height="240" width="reference" @command="onCommand">
                        <DooButton>最大高度 + 同宽的长按钮</DooButton>
                    </DooDropdown>
                    <DooDropdown :items="menuItems" @command="onCommand">
                        <DooButton>自定义项</DooButton>
                        <template #item="{item}">
                            <template v-if="item.command === 'edit'">
                                <DooIcon :icon="Pencil" class="text-[16px] text-primary-text" />
                                <span class="flex-1 font-medium text-primary-text">{{ item.label }}（自定义）</span>
                            </template>
                        </template>
                    </DooDropdown>
                </div>
                <DooDropdown :items="menuItems" trigger="contextmenu" block @command="onCommand">
                    <div class="flex h-24 w-full items-center justify-center rounded-block border border-dashed border-border text-text-3">在这里点右键</div>
                </DooDropdown>
                <DooButton @click="contextMenu?.openAt($event.currentTarget as Element)">openAt 贴着这个按钮</DooButton>
                <DooDropdown ref="contextMenu" :items="menuItems" trigger="manual" @command="onCommand" />
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">文字提示</h2>
                <div class="flex flex-wrap items-center gap-2">
                    <DooButton v-tooltip="'上方提示'">上</DooButton>
                    <DooButton v-tooltip.bottom="'下方提示'">下</DooButton>
                    <DooButton v-tooltip.left="'左侧提示'">左</DooButton>
                    <DooButton v-tooltip.right="'右侧提示，文字很长的时候会换行，最宽 240px'">右</DooButton>
                    <DooButton v-tooltip="'第一行\n第二行'">换行</DooButton>
                    <div v-tooltip.overflow class="w-40 truncate text-text-2">只有截断时才提示：这是一段很长很长的文字</div>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">复选框 / 单选 / 开关</h2>
                <div class="flex flex-wrap items-center gap-6">
                    <DooCheckbox v-model="agree">同意（{{ agree }}）</DooCheckbox>
                    <DooCheckbox v-model="flag" :true-value="1" :false-value="0">数字值（{{ flag }}）</DooCheckbox>
                    <DooCheckbox :model-value="true">只显示</DooCheckbox>
                    <DooCheckbox :model-value="true" disabled>禁用勾选</DooCheckbox>
                    <DooCheckbox disabled>禁用</DooCheckbox>
                    <DooCheckbox v-model="halfChecked" :indeterminate="fruits.length > 0 && fruits.length < allFruits.length" @update:model-value="value => fruits = value ? [...allFruits] : []">全选</DooCheckbox>
                </div>
                <DooCheckboxGroup v-model="fruits">
                    <DooCheckbox v-for="item in allFruits" :key="item" :value="item">{{ item }}</DooCheckbox>
                </DooCheckboxGroup>
                <div class="text-[12px] text-text-3">{{ fruits }}</div>
                <DooRadioGroup v-model="mode">
                    <DooRadio value="open">开启</DooRadio>
                    <DooRadio value="close">关闭</DooRadio>
                    <DooRadio value="auto" disabled>自动（禁用）</DooRadio>
                </DooRadioGroup>
                <DooRadioGroup v-model="mode" vertical>
                    <DooRadio value="open">竖排：开启</DooRadio>
                    <DooRadio value="close">竖排：关闭</DooRadio>
                </DooRadioGroup>
                <div class="flex flex-wrap items-center gap-3">
                    <DooRadioGroup v-model="segment" type="button">
                        <DooRadio value="list">列表</DooRadio>
                        <DooRadio value="board">看板</DooRadio>
                        <DooRadio value="gantt">甘特图</DooRadio>
                    </DooRadioGroup>
                    <DooRadioGroup v-model="segment" type="button" size="sm">
                        <DooRadio value="list">列表</DooRadio>
                        <DooRadio value="board">看板</DooRadio>
                        <DooRadio value="gantt" disabled>甘特图</DooRadio>
                    </DooRadioGroup>
                </div>
                <div class="flex items-center gap-4">
                    <DooSwitch v-model="enabled" />
                    <span class="text-text-3">{{ enabled }}</span>
                    <DooSwitch :model-value="true" disabled />
                    <DooSwitch disabled />
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">数字输入 / 滑块</h2>
                <div class="flex flex-wrap items-center gap-3">
                    <DooInputNumber v-model="amount" :min="0" :max="10" />
                    <DooInputNumber v-model="price" :step="0.1" :precision="2" size="small" />
                    <DooInputNumber v-model="amount" :min="0" size="large">
                        <template #append>分钟</template>
                    </DooInputNumber>
                    <DooInputNumber v-model="amount" disabled />
                    <span class="text-text-3">{{ amount }} / {{ price }}</span>
                </div>
                <div class="max-w-[320px] space-y-3">
                    <DooSlider v-model="volume" @change="value => volumeCommitted = value" />
                    <div class="text-[12px] text-text-3">拖动中 {{ volume }}，松手 {{ volumeCommitted }}</div>
                    <DooSlider :model-value="30" disabled />
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">下拉选择</h2>
                <div class="grid max-w-[480px] gap-3">
                    <DooSelect v-model="single" placeholder="单选" clearable>
                        <DooOption v-for="item in kinds" :key="item.value" :value="item.value">{{ item.label }}</DooOption>
                        <DooOption value="delete" danger>删除（红字）</DooOption>
                        <DooOption value="lock" disabled>禁用项</DooOption>
                    </DooSelect>
                    <DooSelect v-model="multiple" multiple :max="3" clearable placeholder="多选，最多 3 项">
                        <DooOption v-for="item in kinds" :key="item.value" :value="item.value">{{ item.label }}</DooOption>
                    </DooSelect>
                    <DooSelect v-model="grouped" placeholder="分组 + 本地搜索" filterable size="small">
                        <DooOptionGroup label="常用">
                            <DooOption value="task">任务</DooOption>
                            <DooOption value="project">项目</DooOption>
                        </DooOptionGroup>
                        <DooOptionGroup label="其他">
                            <DooOption value="file">文件</DooOption>
                            <DooOption value="report">汇报</DooOption>
                        </DooOptionGroup>
                    </DooSelect>
                    <DooSelect v-model="filtered" multiple filterable placeholder="多选 + 本地搜索">
                        <DooOption v-for="i in 30" :key="i" :value="i">选项 {{ i }}</DooOption>
                    </DooSelect>
                    <DooSelect v-model="remoteValue" filterable :remote-method="remoteSearch" :loading="remoteLoading" placeholder="远程搜索（输入试试）">
                        <DooOption v-for="item in remoteList" :key="item" :value="item">{{ item }}</DooOption>
                    </DooSelect>
                    <DooSelect model-value="task" disabled>
                        <DooOption value="task">任务（禁用）</DooOption>
                    </DooSelect>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">表单</h2>
                <DooForm ref="form" :model="formData" :rules="formRules" class="max-w-[520px]" @submit="submitForm">
                    <DooFormItem label="名称" prop="name">
                        <DooInput v-model="formData.name" placeholder="2–20 个字" />
                    </DooFormItem>
                    <DooFormItem label="邮箱（失焦校验）" prop="email">
                        <DooInput v-model="formData.email" />
                    </DooFormItem>
                    <DooFormItem label="类型" prop="type">
                        <DooSelect v-model="formData.type">
                            <DooOption v-for="item in kinds" :key="item.value" :value="item.value">{{ item.label }}</DooOption>
                        </DooSelect>
                    </DooFormItem>
                    <DooFormItem label="天数" prop="days">
                        <DooInputNumber v-model="formData.days" :min="0">
                            <template #append>天</template>
                        </DooInputNumber>
                    </DooFormItem>
                    <DooFormItem label="通知">
                        <DooSwitch v-model="formData.notify" />
                    </DooFormItem>
                    <DooFormItem>
                        <div class="flex gap-2">
                            <DooButton type="primary" html-type="submit">提交</DooButton>
                            <DooButton @click="form?.resetFields()">重置</DooButton>
                        </div>
                    </DooFormItem>
                </DooForm>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">日期 / 时间</h2>
                <div class="grid max-w-[480px] gap-3">
                    <DooDatePicker v-model="day" />
                    <DooDatePicker v-model="dayText" value-format="YYYY-MM-DD" format="YYYY/MM/DD" :disabled-date="date => date.getDay() === 0" placeholder="字符串值，周日不可选" />
                    <DooDatePicker v-model="dateTime" type="datetime" />
                    <DooDatePicker v-model="dayRange" type="daterange" :shortcuts="shortcuts" placeholder="日期范围 + 快捷项" />
                    <DooDatePicker v-model="timeRange" type="datetimerange" :shortcuts="shortcuts" placeholder="日期时间范围" @ok="toast.success('确定')" />
                    <DooDatePicker v-model="customRange" v-model:open="customOpen" type="datetimerange">
                        <DooButton>自定义触发：{{ dateLabel(customRange) }}</DooButton>
                    </DooDatePicker>
                    <DooTimePicker v-model="time" />
                    <DooTimePicker v-model="timeSpan" type="timerange" placeholder="时间范围" size="small" />
                    <DooDatePicker model-value="2026-11-15" value-format="YYYY-MM-DD" disabled />
                    <p class="text-[13px] text-text-3">值：{{ dateLabel(day) }} ｜ {{ dateLabel(dayText) }} ｜ {{ dateLabel(timeRange) }} ｜ {{ time }}</p>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">颜色 / 上传</h2>
                <div class="grid max-w-[480px] gap-3">
                    <DooColorPicker v-model="color" />
                    <DooColorPicker model-value="" size="large" />
                    <DooUpload
                        action="/api/ui-kit/upload-demo"
                        multiple
                        :format="['jpg', 'png', 'txt']"
                        :max-size="1024"
                        @start="onUploadStart"
                        @format-error="file => toast.warning(`格式不支持：${file.name}`)"
                        @exceeded-size="file => toast.warning(`超过 1M：${file.name}`)"
                        @error="(_, item) => toast.error(`上传失败：${item.name}`)"
                    >
                        <DooButton :icon="Upload">上传文件</DooButton>
                    </DooUpload>
                    <p class="text-[13px] text-text-3">支持 jpg / png / txt，1M 内；演示地址不存在，上传会失败</p>
                    <p v-for="item in uploads" :key="item.uid" class="text-[13px] text-text-2">{{ item.name }} · {{ item.status }} · {{ Math.round(item.percentage) }}%</p>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">提示条</h2>
                <div class="grid max-w-[560px] gap-3">
                    <DooAlert>默认 info，不带图标</DooAlert>
                    <DooAlert type="success" show-icon>保存成功</DooAlert>
                    <DooAlert type="warning" show-icon>仅管理员可修改</DooAlert>
                    <DooAlert v-if="alertVisible" type="danger" show-icon closable @close="alertVisible = false">
                        连接已断开
                        <template #desc>请检查网络后重试，关闭后点下面按钮恢复</template>
                    </DooAlert>
                    <DooButton v-else size="small" class="justify-self-start" @click="alertVisible = true">恢复提示条</DooButton>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">头像 / 徽标 / 标签 / 分隔线</h2>
                <div class="flex flex-wrap items-center gap-5">
                    <DooAvatar src="/images/avatar/default_10.png" />
                    <DooAvatar :size="40" class="bg-info">张</DooAvatar>
                    <DooAvatar :src="avatarBroken" :size="48" class="bg-warning">图</DooAvatar>
                    <DooBadge :count="5"><DooAvatar :size="40" class="bg-primary">李</DooAvatar></DooBadge>
                    <DooBadge :count="1200"><DooButton>消息</DooButton></DooBadge>
                    <DooBadge dot><DooButton :icon="Star" /></DooBadge>
                    <DooBadge :count="12" type="neutral" />
                    <DooBadge :count="8" type="primary" size="small" />
                    <DooBadge text="new" type="info" />
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <DooTag>默认</DooTag>
                    <DooTag type="primary">主色</DooTag>
                    <DooTag type="success">已完成</DooTag>
                    <DooTag type="warning">待处理</DooTag>
                    <DooTag type="danger">已逾期</DooTag>
                    <DooTag type="info">进行中</DooTag>
                    <DooTag color="var(--color-status-progress)"><DooIcon :icon="Flag" />自定义色</DooTag>
                    <DooTag type="primary" size="small">小号</DooTag>
                    <DooTag type="info" @click="toast.info('点了标签')">可点击</DooTag>
                </div>
                <DooDivider />
                <DooDivider>高级设置（分段标题，文字过长时省略号）</DooDivider>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">进度</h2>
                <div class="grid max-w-[480px] gap-3">
                    <DooProgress :percent="progress" />
                    <DooProgress :percent="100" />
                    <DooProgress :percent="62" status="danger" :stroke-width="4" />
                    <DooProgress :percent="30" hide-info />
                </div>
                <div class="flex items-center gap-5">
                    <DooProgressCircle :percent="progress" />
                    <DooProgressCircle :percent="100" :size="56" />
                    <DooProgressCircle :percent="70" status="danger" :size="56" :stroke-width="6">
                        <span class="text-[11px]">失败</span>
                    </DooProgressCircle>
                    <DooButton size="small" @click="progress = (progress + 15) % 115">+15%</DooButton>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">折叠面板</h2>
                <div class="grid max-w-[560px] gap-4">
                    <DooCollapse v-model="collapseOne" accordion>
                        <DooCollapseItem name="base">
                            <template #title>基本信息（手风琴，再点收起）</template>
                            <p class="text-text-2">项目名称、负责人、起止时间等。</p>
                        </DooCollapseItem>
                        <DooCollapseItem name="member">
                            <template #title>
                                <span class="flex-1">成员</span>
                                <DooButton size="small" type="text" @click.stop="toast.info('标题里的按钮不触发展开')">添加</DooButton>
                            </template>
                            <DooInput placeholder="收起时不可聚焦" />
                        </DooCollapseItem>
                        <DooCollapseItem name="more">
                            <template #title>更多设置</template>
                            <p v-for="i in 4" :key="i" class="leading-7 text-text-2">第 {{ i }} 行内容</p>
                        </DooCollapseItem>
                    </DooCollapse>
                    <DooCollapse v-model="collapseMany" simple>
                        <DooCollapseItem name="a">
                            <template #title>simple 多开 A</template>
                            <p class="text-text-2">无外框，只留分隔线</p>
                        </DooCollapseItem>
                        <DooCollapseItem name="b">
                            <template #title>simple 多开 B</template>
                            <p class="text-text-2">v-model：{{ collapseMany }}</p>
                        </DooCollapseItem>
                    </DooCollapse>
                </div>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">标签页</h2>
                <DooTabs v-model="tab" class="max-w-[560px]">
                    <DooTabPane name="all" label="全部" :count="128">
                        <DooInput placeholder="切换标签后输入内容保留" />
                    </DooTabPane>
                    <DooTabPane name="unread" label="未读" :count="3" count-type="danger"><p class="text-text-2">未读消息</p></DooTabPane>
                    <DooTabPane v-if="extraTab" name="extra" label="动态插入"><p class="text-text-2">v-if 插入在中间，按 DOM 顺序排</p></DooTabPane>
                    <DooTabPane name="mine" label="我负责的"><p class="text-text-2">我负责的任务</p></DooTabPane>
                    <DooTabPane name="disabled" label="已禁用" disabled />
                    <DooTabPane v-for="i in 5" :key="i" :name="`more${i}`" :label="`很长的标签 ${i}`"><p class="text-text-2">第 {{ i }} 个</p></DooTabPane>
                </DooTabs>
                <DooSwitch v-model="extraTab" /> <span class="text-[14px] text-text-2">插入「动态插入」标签 · 当前：{{ tab }}</span>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">分页</h2>
                <DooPage v-model:current="page" v-model:page-size="pageSize" :total="456" show-total show-sizer show-elevator />
                <p class="text-[13px] text-text-2">第 {{ page }} 页，每页 {{ pageSize }} 条</p>
                <DooPage :total="60" :current="2" />
                <DooPage v-model:current="simplePage" :total="456" simple />
                <DooPage :total="50" :current="2" disabled show-total />
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">表格</h2>
                <p class="text-[13px] text-text-2">表头吸顶 + 内部滚动（max-height）；勾选（Shift 连选，「会议纪要」不可勾选）、排序（升序 → 降序 → 不排序）、拖动「名称」「大小」表头右边缘调列宽、单行省略</p>
                <DooTable
                    v-model:selection="tableSelection"
                    v-model:sort="tableSort"
                    :columns="tableColumns"
                    :data="tableRows"
                    :max-height="260"
                    :row-disabled="row => row.id === 4"
                    selectable
                    stripe
                >
                    <template #cell-size="{value}">{{ value }} KB</template>
                    <template #cell-actions>
                        <span class="inline-flex gap-1 whitespace-nowrap">
                            <DooButton type="text" size="small">查看</DooButton>
                            <DooButton type="text" size="small">还原</DooButton>
                            <DooButton type="text" size="small" :icon="Trash2" />
                        </span>
                    </template>
                </DooTable>
                <p class="text-[13px] text-text-2">已勾选：{{ selectedNames(tableSelection) }}；排序：{{ tableSort ? `${tableSort.key} ${tableSort.order}` : '无' }}</p>
                <p class="text-[13px] text-text-2">small + highlight-row（点击行高亮）；加载中 / 空数据</p>
                <div class="grid grid-cols-2 gap-4 narrow:grid-cols-1">
                    <DooTable v-model:current="tableCurrent" :columns="smallColumns" :data="tableRows.slice(0, 3)" size="small" highlight-row />
                    <DooTable :columns="smallColumns" :data="[]" :loading="tableLoading" size="small" />
                </div>
                <DooButton size="small" @click="tableLoading = !tableLoading">切换加载中</DooButton>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">底部面板</h2>
                <DooButton @click="sheetOpen = true">打开底部面板</DooButton>
                <DooSheet v-model:open="sheetOpen" title="底部面板">
                    <template #action><span @click="sheetOpen = false">完成</span></template>
                    <div class="space-y-2 px-5 pb-4">
                        <p v-for="i in 20" :key="i" class="leading-8">第 {{ i }} 行</p>
                    </div>
                </DooSheet>
            </section>

            <section class="space-y-3">
                <h2 class="text-[16px] font-medium text-text-2">加载 / 色块</h2>
                <div class="flex items-center gap-6">
                    <DooSpin />
                    <DooSpin size="large" />
                    <div class="relative h-20 w-40 rounded-block border border-border">
                        <DooSpin fix />
                    </div>
                    <div class="flex gap-2 text-[20px]">
                        <DooColorSwatch color="var(--color-primary)" />
                        <DooColorSwatch color="var(--color-warning)" checked />
                        <DooColorSwatch color="var(--color-danger)" />
                    </div>
                </div>
            </section>
        </div>
    </div>
</template>
