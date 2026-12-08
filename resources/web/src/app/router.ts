/**
 * 路由表：路径和路由名沿用旧版（外部链接、客户端、推送都按这些地址打开）
 */
import {getActivePinia} from 'pinia'
import {createRouter, createWebHashHistory, createWebHistory, type RouteRecordRaw} from 'vue-router'
import {isApp, isWechat} from '@/platform/env'
import {isLocalHost} from '@/platform/location'
import {reloadPage} from '@/platform/page'
import {useUserStore} from '@/user/store'

declare module 'vue-router' {
    interface RouteMeta {
        /** 透明叠在别的界面上的页面：不显示 AI 助手、会议等常驻界面 */
        overlay?: boolean
    }
}

const settingRoutes: RouteRecordRaw[] = [
    {name: 'manage-setting-checkin', path: 'checkin', component: () => import('@/checkin/CheckinSettingPage.vue')},
    {name: 'manage-setting-personal', path: 'personal', component: () => import('@/setting/PersonalPage.vue')},
    {name: 'manage-setting-password', path: 'password', component: () => import('@/setting/PasswordPage.vue')},
    {name: 'manage-setting-email', path: 'email', component: () => import('@/setting/EmailPage.vue')},
    {name: 'manage-setting-language', path: 'language', component: () => import('@/setting/LanguagePage.vue')},
    {name: 'manage-setting-theme', path: 'theme', component: () => import('@/setting/ThemePage.vue')},
    {name: 'manage-setting-keyboard', path: 'keyboard', component: () => import('@/setting/KeyboardPage.vue')},
    {name: 'manage-setting-app-window', path: 'app-window', component: () => import('@/setting/AppWindowPage.vue')},
    {name: 'manage-setting-delete', path: 'delete', component: () => import('@/setting/DeleteAccountPage.vue')},
    {name: 'manage-setting-device', path: 'device', component: () => import('@/setting/DevicePage.vue')},
    {name: 'manage-setting-access-token', path: 'access-token', component: () => import('@/setting/AccessTokenPage.vue')},
    {name: 'manage-setting-version', path: 'version', component: () => import('@/setting/UpdateLogPage.vue')},
    {name: 'manage-setting-license', path: 'license', component: () => import('@/setting/LicensePage.vue')},
    {name: 'manage-setting-system-update', path: 'system-update', component: () => import('@/setting/SystemUpdatePage.vue')},
    {name: 'manage-setting-system', path: 'system', component: () => import('@/setting/system/SystemSettingPage.vue')},
]

const singleRoutes: RouteRecordRaw[] = [
    {name: 'single-file-msg', path: 'file/msg/:msgId', component: () => import('@/file/single/SingleMessageFilePage.vue')},
    {name: 'single-file-task', path: 'file/task/:fileId', component: () => import('@/file/single/SingleTaskFilePage.vue')},
    {name: 'single-file', path: 'file/:codeOrFileId', component: () => import('@/file/single/SingleFilePage.vue')},
    {name: 'single-report-edit', path: 'report/edit/:reportEditId', component: () => import('@/report/single/SingleReportEditPage.vue')},
    {name: 'single-apps', path: 'apps/:name', component: () => import('@/microapp/SingleAppsPage.vue')},
    // 外部应用的宿主页：透明叠在 Electron 外部标签上，不显示常驻界面
    {name: 'single-apps-inject', path: 'apps-inject/:name', component: () => import('@/microapp/InjectHostPage.vue'), meta: {overlay: true}},
    {name: 'single-report-detail', path: 'report/detail/:reportDetailId', component: () => import('@/report/single/SingleReportDetailPage.vue')},
    {name: 'single-task-content', path: 'task/content/:taskId', component: () => import('@/task/SingleTaskContentPage.vue')},
    {name: 'single-valid-email', path: 'valid/email', component: () => import('@/user/ValidEmailPage.vue')},
    {
        // 会话、任务独立页共用外壳（登记打开会话 / 任务等命令，挂弹窗）
        path: '',
        component: () => import('@/shell/SingleShell.vue'),
        children: [
            {name: 'single-task', path: 'task/:taskId', component: () => import('@/task/SingleTaskPage.vue')},
            {name: 'single-dialog', path: 'dialog/:dialogId', component: () => import('@/dialog/SingleDialogPage.vue')},
        ],
    },
]

const routes: RouteRecordRaw[] = [
    {name: 'index', path: '/', component: () => import('./pages/IndexPage.vue')},
    {name: 'pro', path: '/pro', component: () => import('./pages/ProPage.vue')},
    {name: 'meeting', path: '/meeting/:meetingId?/:sharekey?', component: () => import('@/meeting/MeetingPage.vue')},
    {
        name: 'manage',
        path: '/manage',
        component: () => import('@/shell/ManageLayout.vue'),
        children: [
            {name: 'manage-dashboard', path: 'dashboard', component: () => import('@/dashboard/DashboardPage.vue')},
            {name: 'manage-calendar', path: 'calendar', component: () => import('@/calendar/CalendarPage.vue')},
            {name: 'manage-messenger', path: 'messenger/:dialogAction?', component: () => import('@/dialog/MessengerPage.vue')},
            // 移动端会话页（横屏在消息页右侧或会话弹窗里打开）
            {name: 'manage-dialog', path: 'dialog/:dialogId(\\d+)', component: () => import('@/dialog/DialogPage.vue')},
            // 窄屏任务详情页（宽屏用任务弹窗）
            {name: 'manage-task', path: 'task/:taskId(\\d+)', component: () => import('@/task/TaskPage.vue')},
            {name: 'manage-setting', path: 'setting', component: () => import('@/setting/SettingPage.vue'), children: settingRoutes},
            {name: 'manage-project-invite', path: 'project/invite/:inviteId?', component: () => import('@/project/invite/ProjectInvitePage.vue')},
            {name: 'manage-project', path: 'project/:projectId', component: () => import('@/project/ProjectPage.vue')},
            {name: 'manage-file', path: 'file/:folderId?/:fileId?', component: () => import('@/file/FileRoute.vue')},
            {name: 'manage-application', path: 'application', component: () => import('@/application/ApplicationPage.vue')},
            // 应用的整页打开（服务器的 /apps/* 是应用自己的地址，这里放在 /manage 下）
            {name: 'manage-apps', path: 'apps/:id/:key', component: () => import('@/microapp/MicroAppRoute.vue')},
            {name: 'manage-search', path: 'search', component: () => import('@/search/SearchPage.vue')},
            // Doo 组件库预览，不进菜单
            {name: 'manage-ui-kit', path: 'ui-kit', component: () => import('@/ui/preview/UiKitPage.vue')},
        ],
    },
    {
        path: '/single',
        children: singleRoutes,
    },
    {name: 'token', path: '/token', component: () => import('./pages/TokenPage.vue')},
    {name: 'login', path: '/login', component: () => import('@/login/LoginPage.vue')},
    {name: 'preload', path: '/preload', component: () => import('./pages/PreloadPage.vue')},
    {
        // 第 3 步技术验证的实验页，验收后删除
        path: '/lab',
        component: () => import('@/lab/LabShell.vue'),
        children: [
            {path: '', component: () => import('@/lab/StackHome.vue')},
            {path: 'stack/:id', component: () => import('@/lab/StackDetail.vue')},
            {path: 'chat', component: () => import('@/lab/ChatLab.vue')},
        ],
    },
    {name: '404', path: '/:pathMatch(.*)*', component: () => import('./pages/NotFoundPage.vue')},
]

/** Electron、App 内置资源从 localhost 加载，没有后端兜底路由，只能用 hash 路由 */
export const isHashRouter = isLocalHost(window.location.href)

export const router = createRouter({
    history: isHashRouter ? createWebHashHistory() : createWebHistory(),
    routes,
})

// 未登录直接进入 /manage/... 时跳去登录页并带上原地址（微信打开项目邀请链接除外，留给微信引导图）
router.beforeEach(to => {
    if (!getActivePinia() || !to.matched.some(record => record.name === 'manage')) {
        return
    }
    if (useUserStore().userId > 0 || (isWechat && to.name === 'manage-project-invite')) {
        return
    }
    const from = new URL(router.resolve(to).href, window.location.origin).href
    return {name: 'login', query: {from}, replace: true}
})

const CHUNK_RELOAD_KEY = '__dootask_chunk_reload__'
const CHUNK_RELOAD_WINDOW = 10_000

/** 动态导入路由 chunk 失败（如 App 本地服务中断/重启或发版替换） */
export function isChunkLoadError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error ?? '')
    return /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(message)
}

/**
 * 路由懒加载失败自愈：WebKit 会将失败的 ESM import 缓存进 Module Map，原地再次点击仍会失败；
 * 在 App 本地服务模式下先切至目标 hash 再重载一次（10 秒内同一路径最多一次，防止循环刷新）
 */
export function recoverChunkLoadError(error: unknown, targetPath: string): boolean {
    if (!isChunkLoadError(error) || !isApp || !isHashRouter || !targetPath) {
        return false
    }
    try {
        const raw = sessionStorage.getItem(CHUNK_RELOAD_KEY)
        if (raw) {
            const last = JSON.parse(raw) as {path?: string, at?: number}
            if (last.path === targetPath && typeof last.at === 'number' && Date.now() - last.at < CHUNK_RELOAD_WINDOW) {
                console.warn('[router] chunk 重载冷却中，跳过自动刷新', {targetPath})
                return false
            }
        }
        sessionStorage.setItem(CHUNK_RELOAD_KEY, JSON.stringify({path: targetPath, at: Date.now()}))
    } catch {
        // sessionStorage 不可用时仍尝试恢复一次
    }
    console.warn('[router] 动态模块加载失败，切至目标路径并刷新恢复', {targetPath, error})
    window.location.hash = `#${targetPath.startsWith('/') ? targetPath : `/${targetPath}`}`
    reloadPage()
    return true
}

router.onError((error, to) => {
    recoverChunkLoadError(error, to?.fullPath ?? '')
})
