<script setup lang="ts">
/**
 * 文件页（/manage/file/:folderId?/:fileId?）
 * - 板块：我的文件、共享文件、协作文件（列表见 collaboration/），记在地址的 ?board= 里（移动端各层各看自己的地址）；
 *   地址没带时用上次的板块补上。切换板块原地替换、不留历史：移动端先退掉文件夹的各层再换，回到该板块根目录；
 *   桌面回到该板块最后所在的文件夹（已不在缓存时回根目录）
 * - 换文件夹：进下一级前进；去上级时历史里有就后退到那一层，没有就原地替换（按返回播放动画）；其余（如定位到别处）前进
 * - 共享文件根目录可按来源筛选；网格 / 表格两种视图，表格排序记住
 * - 进入、切换文件夹时先显示缓存再拉接口；拉不到时提示原因，确定后回根目录
 * - 搜索：按名称过滤缓存，同时 600ms 防抖调后端搜索；换文件夹时清空搜索和勾选
 * - 全局搜索定位到文件时（shakeFile），等文件出现在列表里滚到它并抖动
 * - WebSocket 重连 5 秒后重拉；移动端没有上一页时，返回去上级文件夹，根目录去应用页
 * - 只在自己是当前页面时做上面这些（移动端栈底下的层回到栈顶时再拉）
 * - 文件右键 / 长按 / 更多按钮弹文件菜单；空白处右键（仅鼠标、横屏）与 + 按钮弹新建菜单
 * - 头部"更多"菜单只有 WebDAV（协作文件板块与 + 一起隐藏）
 * - 新建：在列表里插一个临时项（文件夹排最前，文件排在文件夹后）直接输入名称；重命名同样在原位输入
 * - 剪切与多选互斥：剪切后清空勾选，再勾选时取消剪切；切换板块取消剪切；底部操作条出现时列表底部留出位置
 * - 网格视图可用鼠标在空白处框选
 * - 上传：新建菜单选文件 / 文件夹；桌面拖入（显示遮罩）或粘贴文件先确认再传，同名的只传一个，不支持文件夹（任务与列表见 upload.ts）
 * - 打开文件：地址带上文件 id；网页在抽屉里查看 / 编辑（移动端是单独一层，见 FileRoute），客户端开独立窗口后去掉地址里的文件 id
 *   关抽屉先确认放弃未保存的修改，再去掉地址里的文件 id；列表里没有这个文件时不打开
 */
import {computed, nextTick, onActivated, onDeactivated, onScopeDispose, ref, useTemplateRef, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {useEventListener, watchDebounced} from '@vueuse/core'
import {ArrowDown, ArrowUp, Ellipsis, Plus, RotateCw, Search, Users} from 'lucide-vue-next'
import {ApiError} from '@/api/client'
import {checkFavorite, toggleFavorite} from '@/app/favorite'
import {canGoBack, goBackQuietly, goBackTo, goForward, replaceBack, stepsThrough} from '@/app/navigation'
import {openWindow} from '@/app/open'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import FileConfirm from '@/dialog/input/FileConfirm.vue'
import {$L} from '@/i18n'
import {isClient} from '@/platform/env'
import {apiUrl} from '@/platform/url'
import {socketState} from '@/realtime/socket'
import {shellOpenNative} from '@/shared-webview/shell'
import {onBackHandler} from '@/shell/back'
import {runCommand} from '@/shell/commands'
import NavBar from '@/shell/mobile/NavBar.vue'
import NavBarButton from '@/shell/mobile/NavBarButton.vue'
import {tabLocation} from '@/shell/tabs'
import {idbSet} from '@/storage/idb'
import {dialog} from '@/ui/dialog'
import type DooDropdown from '@/ui/DooDropdown.vue'
import {useCloseMenuOnScroll, type DropdownOption} from '@/ui/dropdown'
import EmptyIcon from '@/ui/EmptyIcon.vue'
import type {PointTarget} from '@/ui/popper'
import type {TableRowKey} from '@/ui/table'
import {useTouch} from '@/ui/viewport'
import {useUserStore} from '@/user/store'
import {scrollIntoViewX} from '@/utils/scroll'
import {chooseFiles, hasFolder} from '@/utils/upload'
import {shearIds} from './clipboard'
import FileViewer from './content/FileViewer.vue'
import {useDragSelect} from './drag-select'
import FileActionBar from './FileActionBar.vue'
import FileGrid, {type FileEditing} from './FileGrid.vue'
import FileIcon from './FileIcon.vue'
import FileLinkModal from './FileLinkModal.vue'
import FilePackPanel from './FilePackPanel.vue'
import FileSender from './FileSender.vue'
import FileShareModal from './FileShareModal.vue'
import FileTable from './FileTable.vue'
import CollaborationFileList from './collaboration/CollaborationFileList.vue'
import {fileFullName, folderPath, isFileBoard, visibleFiles, type FileBoard, type SharedSource} from './list'
import {fileMenu, newFileMenu, newFileType, type FileCommand, type NewFileType} from './menu'
import {confirmDownload, confirmLeaveShare, confirmPack, confirmRemove, copyFile, moveFiles, saveFileName} from './operations'
import {usePackStore} from './pack'
import {filePanel} from './panel'
import {boardFolders, collabViewMode, fileBoard, fileSort, fileViewMode} from './preferences'
import {shakeFile, shakeFileId} from './shake'
import {useFileStore, type FileItem} from './store'
import FileUploadPanel from './FileUploadPanel.vue'
import {useUploadStore, type UploadedFile} from './upload'
import ViewSwitch from './ViewSwitch.vue'
import WebDavModal from './WebDavModal.vue'

const SEARCH_DELAY = 600
const RECONNECT_DELAY = 5000
const SHAKE_TIME = 600
const SHAKE_CLASS = 'animate-shake'
/** 新建中的临时项 */
const DRAFT_ID = -1

const route = useRoute()
const router = useRouter()
const store = useFileStore()
const user = useUserStore()
const pack = usePackStore()
const uploader = useUploadStore()
const touch = useTouch()
const root = useTemplateRef<HTMLElement>('root')
const navigator = useTemplateRef<HTMLElement>('navigator')
const gridBox = useTemplateRef<HTMLElement>('gridBox')
const menu = useTemplateRef<InstanceType<typeof DooDropdown>>('menu')
const collaboration = useTemplateRef<InstanceType<typeof CollaborationFileList>>('collaboration')

usePageTitle(() => $L('文件'))

const active = ref(true)
/** 激活且是当前地址；移动端页面栈底下预先渲染的层不算 */
const onPage = computed(() => active.value && route.name === 'manage-file' && route.fullPath === router.currentRoute.value.fullPath)
const folderId = computed(() => routeId('folderId'))
const fileId = computed(() => routeId('fileId'))

function routeId(key: string) {
    const value = String(route.params[key] ?? '')
    return /^\d+$/.test(value) ? Number(value) : 0
}

onActivated(() => active.value = true)
onDeactivated(() => active.value = false)

const board = computed<FileBoard>(() => {
    const value = route.query['board']
    return isFileBoard(value) ? value : fileBoard.value
})
const scope = computed(() => board.value === 'collaboration' ? null : board.value)
const source = ref<SharedSource>('all')
const keyword = ref('')
const searchKey = computed(() => keyword.value.trim())
const selection = ref<number[]>([])
const loading = ref(0)
const webDavOpen = ref(false)
const moreItems = [{label: 'WebDAV', command: 'webdav'}]

const files = computed(() => {
    if (!scope.value) {
        return []
    }
    return visibleFiles(store.files, {
        pid: folderId.value,
        board: scope.value,
        source: source.value,
        keyword: searchKey.value,
        userId: user.userId,
    })
})

/** 编辑名称中的文件（新建为临时项）；original 为原名称，没改时不提交 */
const editing = ref<FileEditing & {pid: number, type: string, original: string} | null>(null)
const editName = ref('')
/** 列表：新建时插入临时项 */
const shownFiles = computed(() => {
    const edit = editing.value
    if (edit?.id !== DRAFT_ID) {
        return files.value
    }
    const draft: FileItem = {
        id: DRAFT_ID,
        pid: edit.pid,
        name: '',
        type: edit.type,
        ext: '',
        size: 0,
        userid: user.userId,
        created_id: user.userId,
        share: 0,
        permission: 1000,
    }
    const list = [...files.value]
    const index = edit.type === 'folder' ? 0 : list.filter(file => file.type === 'folder').length
    list.splice(index, 0, draft)
    return list
})
const selectedFiles = computed(() => selection.value.map(id => store.find(id)).filter(file => !!file))
const shearedFiles = computed(() => shearIds.value.map(id => store.find(id)).filter(file => !!file))
const actionBarShown = computed(() => shearedFiles.value.length > 0 || selection.value.length > 0)

const path = computed(() => folderPath(store.files, folderId.value))
/** 面包屑：板块根目录 + 各级文件夹；搜索时只有根目录 */
const crumbs = computed<Pick<FileItem, 'id' | 'name' | 'share' | 'permission'>[]>(() => [
    {id: 0, name: board.value === 'shared' ? $L('共享文件') : $L('我的文件'), share: 0, permission: 1},
    ...(searchKey.value ? [] : path.value),
])
const parentShare = computed(() => path.value.some(({share}) => share))
const showNavigator = computed(() => !!scope.value && (folderId.value > 0 || !!searchKey.value))
const showSource = computed(() => board.value === 'shared' && folderId.value === 0 && !searchKey.value)

const boards = computed<{value: FileBoard, label: string}[]>(() => [
    {value: 'mine', label: $L('我的文件')},
    {value: 'shared', label: $L('共享文件')},
    {value: 'collaboration', label: $L('协作文件')},
])
const sources = computed<{value: SharedSource, label: string}[]>(() => [
    {value: 'all', label: $L('全部')},
    {value: 'byme', label: $L('我共享的')},
    {value: 'tome', label: $L('共享给我的')},
])
const placeholder = computed(() => board.value === 'collaboration' ? $L('搜索名称、会话、项目或任务') : $L('搜索名称'))

const tableSelection = computed({
    get: (): TableRowKey[] => selection.value,
    set: (keys: TableRowKey[]) => selection.value = keys.map(Number),
})

function folderLocation(id: number, value = board.value) {
    return {name: 'manage-file', params: id > 0 ? {folderId: id} : {}, query: {board: value}}
}

/** 文件列表页（不是移动端的单个文件页） */
function isListPage(path: string) {
    const {name, params} = router.resolve(path)
    return name === 'manage-file' && !params['fileId']
}

function browseFolder(id: number) {
    if (id === folderId.value) {
        keyword.value = ''
        return
    }
    const location = folderLocation(id)
    if (goBackTo(location, isListPage)) {
        return
    }
    if (id === 0 || path.value.some(folder => folder.id === id)) {
        replaceBack(location)
    } else {
        goForward(location)
    }
}

/** 头部刷新按钮：协作文件刷新它自己的列表 */
function refresh() {
    if (scope.value) {
        void load()
    } else {
        collaboration.value?.refresh()
    }
}

async function load() {
    const pid = folderId.value
    const current = scope.value
    if (!current) {
        return
    }
    loading.value++
    try {
        await store.load(pid, current)
        boardFolders[current] = pid
        await idbSet('fileFolderId', pid)
    } catch (error) {
        boardFolders[current] = 0
        if (pid === folderId.value && onPage.value && error instanceof ApiError && !error.handled) {
            void dialog.warning({content: error.message, onOk: () => goForward(folderLocation(0), true)})
        }
    } finally {
        loading.value--
    }
}

async function switchBoard(value: FileBoard) {
    if (board.value === value) {
        return
    }
    if (windowState.portrait) {
        const steps = stepsThrough(isListPage)
        if (steps > 0) {
            await goBackQuietly(steps)
        }
        goForward(folderLocation(0, value), true)
        return
    }
    const target = value === 'collaboration' ? 0 : boardFolders[value]
    const exists = target > 0 && store.files.some(({id, type}) => id === target && type === 'folder')
    goForward(folderLocation(exists ? target : 0, value), true)
}

function toggle(file: FileItem) {
    const index = selection.value.indexOf(file.id)
    if (index > -1) {
        selection.value.splice(index, 1)
    } else {
        selection.value.push(file.id)
    }
}

function open(file: FileItem) {
    if (editing.value) {
        return
    }
    if (windowState.portrait && selection.value.length > 0) {
        toggle(file)
        return
    }
    if (file.type === 'folder') {
        browseFolder(file.id)
        return
    }
    if (file.image_url) {
        const images = files.value.filter(({image_url}) => !!image_url)
        runCommand('media.preview', {
            index: images.findIndex(({id}) => id === file.id),
            list: images.map(item => ({src: item.image_url!, width: Number(item.image_width) || 0, height: Number(item.image_height) || 0})),
        })
        return
    }
    if (isClient) {
        openFileWindow(file)
        return
    }
    goForward({name: 'manage-file', params: {folderId: file.pid, fileId: file.id}, query: {board: board.value}})
}

// ---- 查看 / 编辑文件 ----

const viewer = useTemplateRef<InstanceType<typeof FileViewer>>('viewer')
const viewing = ref<FileItem | null>(null)
const viewerOpen = ref(false)

function openFileWindow(file: FileItem) {
    openWindow(apiUrl(`../single/file/${file.id}`), {name: `file-${file.id}`, title: fileFullName(file)})
}

/** 去掉地址里的文件 id：上一页就是所在文件夹时后退，否则替换 */
function closeFileRoute() {
    const location = folderLocation(folderId.value)
    if (!goBackTo(location, () => false)) {
        goForward(location, true)
    }
}

async function beforeViewerClose() {
    if (await viewer.value?.confirmDiscard() === false) {
        return false
    }
    closeFileRoute()
}

// 地址带文件 id：列表里有这个文件才打开；客户端开窗口后去掉文件 id
watch([onPage, fileId, () => store.find(fileId.value)], ([visible, id, file]) => {
    if (!visible) {
        return
    }
    if (!id || !file || file.type === 'folder') {
        viewerOpen.value = false
        return
    }
    if (isClient) {
        openFileWindow(file)
        closeFileRoute()
        return
    }
    viewing.value = file
    viewerOpen.value = true
}, {immediate: true})

// ---- 菜单 ----

const menuOpen = ref(false)
/** 菜单对应的文件，0 为新建菜单 */
const menuFileId = ref(0)
const menuFavorited = ref(false)
const menuFile = computed(() => menuFileId.value > 0 ? store.find(menuFileId.value) : undefined)
const operateId = computed(() => menuOpen.value ? menuFileId.value : 0)
const menuItems = computed<DropdownOption[]>(() => {
    const file = menuFile.value
    if (!file) {
        return newFileMenu()
    }
    return fileMenu(file, {
        userId: user.userId,
        searching: !!searchKey.value,
        selected: selection.value.includes(file.id),
        selectionCount: selection.value.length,
        favorited: menuFavorited.value,
    })
})

/** 弹出文件菜单（file 为 null 时弹新建菜单） */
function showMenu(file: FileItem | null, target: PointTarget) {
    if (file && file.id <= 0) {
        return
    }
    const id = file?.id ?? 0
    menuFileId.value = id
    menuFavorited.value = false
    if (file && file.type !== 'folder') {
        void checkFavorite('file', id).then(value => {
            if (menuFileId.value === id) {
                menuFavorited.value = value
            }
        })
    }
    menu.value?.openAt(target)
}

/** 空白处右键：横屏用鼠标时弹新建菜单 */
function onBlankContextmenu(event: MouseEvent) {
    event.preventDefault()
    if (scope.value && !windowState.portrait && !touch.value) {
        showMenu(null, {x: event.clientX, y: event.clientY})
    }
}

useCloseMenuOnScroll(() => gridBox.value, () => menuOpen.value, () => menu.value?.close())

// ---- 新建、重命名 ----

function createFile(type: NewFileType) {
    if (type === 'upload' || type === 'updir') {
        const directory = type === 'updir'
        void chooseFiles({multiple: true, directory}).then(list => uploadFiles(list, directory))
        return
    }
    if (editing.value) {
        return
    }
    editing.value = {id: DRAFT_ID, saving: false, pid: folderId.value, type, original: ''}
    editName.value = $L('未命名')
    void nextTick(() => root.value?.querySelector(`[data-id="${DRAFT_ID}"]`)?.scrollIntoView({block: 'nearest'}))
}

function rename(file: FileItem) {
    if (editing.value) {
        return
    }
    editing.value = {id: file.id, saving: false, pid: file.pid, type: file.type, original: file.name}
    editName.value = file.name
}

/** 提交名称：空的、没改的直接结束；保存失败时结束编辑（新建的临时项随之去掉） */
async function submitEdit() {
    const edit = editing.value
    if (!edit || edit.saving) {
        return
    }
    const name = editName.value.trim()
    if (!name || name === edit.original) {
        editing.value = null
        return
    }
    edit.saving = true
    const saved = await saveFileName({id: Math.max(edit.id, 0), pid: edit.pid, name, type: edit.type})
    if (editing.value === edit) {
        editing.value = null
    }
    if (saved && edit.id === DRAFT_ID) {
        shakeFile(saved.id)
    }
}

function cancelEdit() {
    editing.value = null
}

// ---- 上传 ----

function uploadFiles(list: File[], directory = false) {
    if (list.length === 0) {
        return
    }
    const names = new Set(files.value.filter(file => file.type !== 'folder').map(fileFullName))
    void uploader.upload(list, {pid: folderId.value, directory, exists: name => names.has(name)})
}

/** 拖入 / 粘贴的文件先确认 */
const uploadConfirm = ref<{open: boolean, files: File[]}>({open: false, files: []})
const dragging = ref(false)
let dragLeaveTimer: ReturnType<typeof setTimeout> | undefined

function confirmUpload(list: File[], source: 'drag' | 'paste', data: DataTransfer | null) {
    if (hasFolder(data)) {
        void dialog.warning(source === 'drag' ? $L('暂不支持拖拽文件夹，请手动上传文件夹。') : $L('暂不支持粘贴文件夹，请手动上传文件夹。'))
        return
    }
    if (list.length > 0) {
        uploadConfirm.value = {open: true, files: list}
    }
}

function onDragOver(event: DragEvent) {
    // 页面里拖动元素（如拖文件进文件夹）不算
    const data = event.dataTransfer
    if (!scope.value || !data?.types.includes('Files') || data.effectAllowed === 'move') {
        return
    }
    event.preventDefault()
    clearTimeout(dragLeaveTimer)
    dragging.value = true
}

function onDragLeave() {
    // 在子元素间移动会先 leave 再 over，稍等一下再收起
    clearTimeout(dragLeaveTimer)
    dragLeaveTimer = setTimeout(() => dragging.value = false, 150)
}

function onDrop(event: DragEvent) {
    if (!dragging.value) {
        return
    }
    event.preventDefault()
    clearTimeout(dragLeaveTimer)
    dragging.value = false
    confirmUpload([...event.dataTransfer?.files ?? []], 'drag', event.dataTransfer)
}

// 粘贴文件上传：只在当前页面、焦点不在输入框里时
useEventListener(document, 'paste', (event: ClipboardEvent) => {
    const target = event.target as HTMLElement | null
    if (!scope.value || !onPage.value || uploadConfirm.value.open || target?.closest('input, textarea, [contenteditable="true"]')) {
        return
    }
    const list = [...event.clipboardData?.files ?? []]
    if (list.length > 0 || hasFolder(event.clipboardData)) {
        event.preventDefault()
        confirmUpload(list, 'paste', event.clipboardData)
    }
})

/** 同名的只传一个 */
function onUploadConfirmed(list: File[]) {
    const names = new Set<string>()
    uploadFiles(list.filter(file => !names.has(file.name) && names.add(file.name)))
}

function locateUploaded(file: UploadedFile) {
    browseFolder(file.pid)
    shakeFile(file.id)
}

// ---- 菜单命令、操作条 ----

function onCommand(command: unknown) {
    const type = newFileType(command)
    if (type) {
        createFile(type)
        return
    }
    const file = menuFile.value
    if (!file) {
        return
    }
    switch (command as FileCommand) {
        case 'open':
            open(file)
            break
        case 'upper':
            keyword.value = ''
            browseFolder(file.pid)
            shakeFile(file.id)
            break
        case 'select':
            toggle(file)
            break
        case 'rename':
            rename(file)
            break
        case 'copy':
            void copyFile(file)
            break
        case 'shear':
            shear([file.id])
            break
        case 'share':
            dialogFile.value = file
            shareOpen.value = true
            break
        case 'leave':
            confirmLeaveShare(file)
            break
        case 'favorite':
            void toggleFavorite('file', file.id)
            break
        case 'send':
            if (shellOpenNative('fileSend', {fileId: file.id, name: fileFullName(file)})) {
                break
            }
            dialogFile.value = file
            sendOpen.value = true
            break
        case 'link':
            dialogFile.value = file
            linkOpen.value = true
            break
        case 'download':
            confirmDownload(file)
            break
        case 'pack':
            confirmPack(selectedFiles.value)
            break
        case 'delete':
            void confirmRemove([file]).then(done => {
                if (done) {
                    selection.value = selection.value.filter(id => id !== file.id)
                }
            })
            break
    }
}

/** 共享、发送、链接弹窗对应的文件 */
const dialogFile = ref<FileItem | null>(null)
const shareOpen = ref(false)
const sendOpen = ref(false)
const linkOpen = ref(false)

function shear(ids: number[]) {
    shearIds.value = ids
    selection.value = []
}

async function paste() {
    if (await moveFiles(shearIds.value, folderId.value, parentShare.value)) {
        shearIds.value = []
    }
}

async function removeSelected() {
    if (await confirmRemove(selectedFiles.value)) {
        selection.value = []
    }
}

// 勾选时取消剪切
watch(() => selection.value.length, count => {
    if (count > 0) {
        shearIds.value = []
    }
})

// ---- 框选 ----

const drag = useDragSelect({
    container: gridBox,
    enabled: () => fileViewMode.value === 'block' && !touch.value,
    selection,
    onStart: () => {
        menu.value?.close()
        // 按下时不会让输入框失焦（框选拦了默认行为），手动失焦提交名称
        if (document.activeElement instanceof HTMLInputElement) {
            document.activeElement.blur()
        }
    },
})
watch(fileViewMode, () => drag.cancel())
onDeactivated(() => {
    drag.cancel()
    menu.value?.close()
})

const hasBoard = computed(() => isFileBoard(route.query['board']))

// 进入、换文件夹或板块：清空搜索和勾选，拉列表；地址没带板块时补上，补完后再拉（监听 hasBoard，避免补齐 query 后 board 值不变漏掉首次拉取）
watch([onPage, folderId, board, hasBoard], ([visible, id, value, ready], [, oldId, oldValue]) => {
    if (id !== oldId || value !== oldValue) {
        keyword.value = ''
        selection.value = []
        editing.value = null
    }
    if (value !== oldValue) {
        source.value = 'all'
        if (oldValue) {
            shearIds.value = []
        }
    }
    if (!visible) {
        return
    }
    fileBoard.value = value
    if (!ready) {
        void router.replace({name: 'manage-file', params: route.params, query: {...route.query, board: value}})
        return
    }
    void load()
}, {immediate: true})

watchDebounced(searchKey, key => {
    if (!key || !scope.value) {
        return
    }
    loading.value++
    store.search(key).catch(error => console.warn('[file]', error)).finally(() => loading.value--)
}, {debounce: SEARCH_DELAY})

let reconnectTimer: ReturnType<typeof setTimeout> | undefined
watch(() => socketState.openCount, count => {
    if (count <= 1) {
        return
    }
    clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => onPage.value && load(), RECONNECT_DELAY)
})
onScopeDispose(() => clearTimeout(reconnectTimer))

// 面包屑滚到当前文件夹
watch(path, () => nextTick(() => {
    const item = navigator.value?.querySelector(`[data-id="${folderId.value}"]`)
    if (navigator.value && item) {
        scrollIntoViewX(navigator.value, item)
    }
}), {immediate: true})

// 定位抖动：记下要定位的文件，等它出现在列表里再滚过去
const pendingShake = ref(0)
watch(shakeFileId, id => {
    if (id > 0) {
        pendingShake.value = id
    }
}, {immediate: true})
watch([pendingShake, files, onPage], () => {
    const id = pendingShake.value
    if (!id || !onPage.value || !files.value.some(file => file.id === id)) {
        return
    }
    pendingShake.value = 0
    void nextTick(() => {
        const element = root.value?.querySelector<HTMLElement>(`[data-id="${id}"]`)
        if (!element) {
            return
        }
        element.scrollIntoView({block: 'nearest'})
        element.classList.add(SHAKE_CLASS)
        setTimeout(() => element.classList.remove(SHAKE_CLASS), SHAKE_TIME)
    })
}, {flush: 'post'})

// 移动端从链接直接打开（没有上一页）时，返回去上级文件夹，根目录去应用页
onScopeDispose(onBackHandler({
    active: () => onPage.value && windowState.portrait && !canGoBack(),
    back: () => {
        const parent = folderId.value > 0 ? store.find(folderId.value)?.pid ?? 0 : -1
        if (parent >= 0) {
            replaceBack(folderLocation(parent))
        } else {
            goForward(tabLocation('application'), true)
        }
    },
}))
</script>

<template>
    <div
        ref="root"
        class="relative flex h-full flex-col"
        :class="windowState.portrait ? 'bg-mobile-page [--mobile-header-bg:transparent]' : 'bg-canvas'"
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
    >
        <!-- 顶上一条拖动窗口（高度同侧栏顶部） -->
        <div v-if="!windowState.portrait" class="titlebar-drag absolute inset-x-0 top-0 h-[47px]" />
        <template v-if="windowState.portrait">
            <NavBar :title="$L('文件')">
                <template #right>
                    <div class="mr-4 flex items-center gap-2">
                        <NavBarButton v-if="uploader.tasks.length > 0" active @click="filePanel = 'upload'">
                            <DooSpin v-if="uploader.uploading" />
                            <DooIcon v-else :icon="ArrowUp" />
                        </NavBarButton>
                        <NavBarButton v-if="pack.tasks.length > 0" active @click="filePanel = 'pack'">
                            <DooSpin v-if="pack.packing" />
                            <DooIcon v-else :icon="ArrowDown" />
                        </NavBarButton>
                        <template v-if="scope">
                            <NavBarButton :icon="Plus" :aria-label="$L('新建')" @click="showMenu(null, $event.currentTarget as Element)" />
                            <DooDropdown :items="moreItems" placement="bottom-end" @command="webDavOpen = true">
                                <NavBarButton :icon="Ellipsis" :aria-label="$L('更多')" />
                            </DooDropdown>
                        </template>
                    </div>
                </template>
            </NavBar>
            <div class="shrink-0 px-4 pt-1 pb-2.5">
                <DooInput v-model="keyword" class="[--input-height:36px] [--input-radius:10px]" :placeholder="placeholder" clearable>
                    <template #prefix><DooIcon :icon="Search" /></template>
                </DooInput>
            </div>
        </template>
        <div v-else class="titlebar-area mx-8 mt-8 mb-4 flex flex-wrap items-center gap-y-[22px]">
            <div class="group titlebar-no-drag flex items-center">
                <h1 class="text-[28px] font-semibold text-text">{{ $L('文件') }}</h1>
                <div v-if="loading === 0" class="ml-3 hidden cursor-pointer items-center text-[15px] text-text group-hover:flex" @click="refresh">
                    <DooIcon :icon="RotateCw" />
                </div>
            </div>
            <div class="flex flex-1 flex-wrap items-center justify-end gap-x-[18px] gap-y-2">
                <div v-if="uploader.tasks.length > 0" class="flex cursor-pointer items-center" @click="filePanel = 'upload'">
                    <DooSpin v-if="uploader.uploading" class="text-[18px]" />
                    <DooButton v-else type="primary" circle :icon="ArrowUp" />
                </div>
                <div v-if="pack.tasks.length > 0" class="flex cursor-pointer items-center" @click="filePanel = 'pack'">
                    <DooSpin v-if="pack.packing" class="text-[18px]" />
                    <DooButton v-else type="primary" circle :icon="ArrowDown" />
                </div>
                <DooInput
                    v-model="keyword"
                    class="titlebar-no-drag [--input-padding:14px] [--input-radius:16px]"
                    :class="board === 'collaboration' ? 'w-60!' : 'w-40!'"
                    :placeholder="placeholder"
                    clearable
                >
                    <template #suffix><DooIcon :icon="Search" /></template>
                </DooInput>
                <template v-if="scope">
                    <DooButton circle :icon="Plus" :aria-label="$L('新建')" @click="showMenu(null, $event.currentTarget as Element)" />
                    <DooDropdown :items="moreItems" placement="bottom-end" @command="webDavOpen = true">
                        <DooButton circle :icon="Ellipsis" :aria-label="$L('更多')" />
                    </DooDropdown>
                </template>
            </div>
        </div>

        <div
            class="flex items-center"
            :class="windowState.portrait ? 'relative z-6 mx-4 mb-1 gap-3' : 'mx-8 mb-1 flex-wrap gap-x-5 gap-y-2'"
        >
            <div
                class="flex items-end"
                :class="windowState.portrait ? 'min-w-0 flex-1 gap-5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden' : 'gap-6'"
            >
                <div
                    v-for="item in boards"
                    :key="item.value"
                    class="relative shrink-0 cursor-pointer px-0.5 pt-1 pb-2 text-[15px] font-medium whitespace-nowrap transition-colors duration-200 hover:text-text"
                    :class="board === item.value ? 'text-text after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-[2px] after:bg-primary' : 'text-text-2'"
                    @click="switchBoard(item.value)"
                >
                    {{ item.label }}
                </div>
            </div>
            <div v-if="!windowState.portrait" class="min-w-3 flex-1" />
            <div
                v-if="showSource"
                class="flex items-center gap-2"
                :class="windowState.portrait && 'absolute top-[calc(100%+10px)] left-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'"
            >
                <span
                    v-for="item in sources"
                    :key="item.value"
                    class="flex h-[30px] shrink-0 cursor-pointer items-center justify-center rounded-[14px] border whitespace-nowrap transition-all duration-200"
                    :class="[
                        windowState.portrait ? 'px-2.5 py-0.5' : 'px-3 py-[3px]',
                        source === item.value
                            ? ['border-primary/50 text-primary', windowState.portrait ? 'bg-[color-mix(in_srgb,var(--color-primary)_8%,var(--color-surface))]' : 'bg-primary/8']
                            : ['border-transparent text-text-2', windowState.portrait ? 'bg-fill' : 'bg-fill-hover'],
                    ]"
                    @click="source = item.value"
                >
                    {{ item.label }}
                </span>
            </div>
            <ViewSwitch v-if="scope" v-model="fileViewMode" />
            <ViewSwitch v-else-if="windowState.portrait" v-model="collabViewMode" />
        </div>

        <template v-if="scope">
            <div
                v-if="showNavigator"
                class="flex shrink-0 items-center leading-6"
                :class="windowState.portrait ? 'mx-4 mt-1.5 h-7 pb-1' : 'mx-8 mt-2 h-6'"
            >
                <ul ref="navigator" class="flex items-center overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <li
                        v-for="(item, index) in crumbs"
                        :key="item.id"
                        class="flex shrink-0 cursor-pointer items-center pl-2 text-[14px] text-primary last:cursor-default last:text-text-2"
                        :data-id="item.id"
                        @click="browseFolder(item.id)"
                    >
                        <span v-if="index > 0" class="-mt-0.5 pr-2 font-[system-ui,sans-serif] text-[16px] leading-none font-medium text-text-2">›</span>
                        <DooIcon v-if="item.share" :icon="Users" class="box-content pr-0.5 text-[16px]" />
                        <span class="inline-block max-w-45 truncate" :title="item.name">{{ item.name }}</span>
                        <span
                            v-if="item.share && item.permission === 0"
                            class="inline-block origin-right scale-80 rounded-[2px] border border-border bg-fill px-[5px] text-[12px] leading-5 text-text-2"
                        >{{ $L('只读') }}</span>
                    </li>
                    <li v-if="searchKey" class="flex shrink-0 items-center pl-2 text-[14px] text-text-2">
                        <span class="-mt-0.5 pr-2 font-[system-ui,sans-serif] text-[16px] leading-none font-medium">›</span>
                        {{ $L('搜索') }} "{{ searchKey }}"
                    </li>
                </ul>
                <div v-if="loading > 0" class="ml-2 flex size-6 items-center justify-center text-[12px]"><DooSpin /></div>
            </div>

            <div
                v-if="fileViewMode === 'table'"
                class="flex min-h-0 flex-1 flex-col"
                :class="[
                    windowState.portrait
                        ? [showSource ? 'mt-12' : showNavigator ? 'mt-1' : 'mt-2', actionBarShown ? 'pb-[calc(84px+var(--safe-bottom))]' : 'pb-(--safe-bottom)']
                        : ['mx-8 mt-4', actionBarShown ? 'mb-21' : 'mb-8'],
                ]"
                @contextmenu="onBlankContextmenu"
            >
                <FileTable
                    v-model:selection="tableSelection"
                    v-model:sort="fileSort"
                    v-model:edit-name="editName"
                    :files="shownFiles"
                    :parent-share="parentShare"
                    :shear-ids="shearIds"
                    :editing="editing"
                    @open="open"
                    @menu="showMenu"
                    @edit-submit="submitEdit"
                    @edit-cancel="cancelEdit"
                />
            </div>
            <div
                v-else-if="shownFiles.length === 0 && loading === 0"
                class="mb-[5%] flex flex-1 flex-col items-center justify-center opacity-80"
                @contextmenu="onBlankContextmenu"
            >
                <EmptyIcon class="text-[64px]" />
                <p class="mt-[18px] text-[14px] leading-none font-medium">{{ $L('没有任何文件') }}</p>
            </div>
            <div
                v-else
                ref="gridBox"
                class="relative min-h-0 flex-1 overflow-auto px-5"
                :class="windowState.portrait
                    ? [showSource ? 'pt-12' : showNavigator ? 'pt-0' : 'pt-3.5', actionBarShown ? 'pb-[calc(84px+var(--safe-bottom))]' : 'pb-[calc(20px+var(--safe-bottom))]']
                    : ['mt-4', actionBarShown ? 'pb-21' : 'pb-5']"
                @contextmenu="onBlankContextmenu"
                @pointerdown="drag.down"
                @pointermove="drag.move"
                @pointerup="drag.end"
                @pointercancel="drag.end"
                @pointerleave="drag.leave"
            >
                <FileGrid
                    v-model:edit-name="editName"
                    :files="shownFiles"
                    :selection="selection"
                    :parent-share="parentShare"
                    :shear-ids="shearIds"
                    :operate-id="operateId"
                    :editing="editing"
                    @open="open"
                    @toggle="toggle"
                    @menu="showMenu"
                    @edit-submit="submitEdit"
                    @edit-cancel="cancelEdit"
                />
                <div
                    v-if="drag.box.value"
                    class="pointer-events-none absolute z-2 border border-dashed border-primary bg-primary/12"
                    :style="drag.style.value ?? undefined"
                />
            </div>

            <FileActionBar
                :sheared="shearedFiles"
                :selected="selectedFiles"
                :folder-id="folderId"
                @paste="paste"
                @cancel-shear="shearIds = []"
                @shear="shear([...selection])"
                @pack="confirmPack(selectedFiles)"
                @remove="removeSelected"
                @cancel-select="selection = []"
            />
        </template>
        <CollaborationFileList v-else ref="collaboration" :keyword="keyword" />

        <FileUploadPanel :above-bar="!!scope && actionBarShown" @locate="locateUploaded" />
        <FilePackPanel :above-bar="!!scope && actionBarShown" />

        <div v-if="dragging" class="absolute inset-0 z-10 flex items-center justify-center bg-surface/78" @click="dragging = false">
            <div class="pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed border-border-hover" />
            <div class="p-3 text-[18px] text-text-2">{{ $L('拖动到这里发送') }}</div>
        </div>

        <DooDropdown
            ref="menu"
            v-model:open="menuOpen"
            trigger="manual"
            :items="menuItems"
            @command="onCommand"
        >
            <template #item="{item}">
                <span v-if="newFileType(item.command)" class="flex items-center">
                    <FileIcon :type="newFileType(item.command)!" class="mr-2 size-5" />
                    {{ item.label }}
                </span>
                <!-- eslint-disable-next-line vue/singleline-html-element-content-newline -->
                <span v-else-if="item.command === 'open' && menuFile" class="flex min-w-0 items-center whitespace-nowrap">{{ item.label }}&nbsp;"<span class="max-w-40 truncate">{{ menuFile.name }}</span>"</span>
            </template>
        </DooDropdown>

        <FileShareModal v-model:open="shareOpen" :file="dialogFile" />
        <FileSender v-model:open="sendOpen" :file="dialogFile" />
        <FileLinkModal v-model:open="linkOpen" :file="dialogFile" />
        <DooDrawer v-model:open="viewerOpen" placement="bottom" :before-close="beforeViewerClose">
            <FileViewer v-if="viewing" ref="viewer" :file="viewing" />
        </DooDrawer>
        <WebDavModal v-model:open="webDavOpen" />
        <FileConfirm v-model:open="uploadConfirm.open" :files="uploadConfirm.files" upload @send="onUploadConfirmed" />
    </div>
</template>
