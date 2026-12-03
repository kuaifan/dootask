<script setup lang="ts">
/**
 * 项目页（/manage/project/:projectId）
 * - all：竖屏显示项目列表；横屏直接打开排第一的项目（没有项目去仪表盘）
 * - 项目 ID：拉项目，成功后拉列表和任务；拉不到时提示原因，确定后去排第一的项目或仪表盘
 * - 当前项目从本地消失（归档、删除、退出、推送）时同样跳走，竖屏返回项目列表
 * - WebSocket 重连 5 秒后、负责人视角切换后重拉当前项目
 * - 离开页面时放掉刚勾完成、暂留原位的任务
 * - 只在自己是当前页面时做上面这些（移动端栈底下的层回到栈顶时再拉）
 */
import {computed, onActivated, onDeactivated, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {ApiError} from '@/api/client'
import {goForward} from '@/app/navigation'
import {windowState} from '@/app/window-state'
import {socketState} from '@/realtime/socket'
import {stackBack} from '@/shell/mobile/navigation'
import {isProjectId, tabLocation} from '@/shell/tabs'
import {useTaskStore} from '@/task/store'
import {dialog} from '@/ui/dialog'
import {useColumnStore} from './columns'
import {sortProjects} from './list'
import MobileProjectList from './MobileProjectList.vue'
import {useOwnerViewStore} from './owner-view'
import ProjectPanel from './panel/ProjectPanel.vue'
import {useProjectStore} from './store'

const RECONNECT_DELAY = 5000

const route = useRoute()
const router = useRouter()
const projects = useProjectStore()
const columns = useColumnStore()
const tasks = useTaskStore()
const ownerView = useOwnerViewStore()

const active = ref(true)
/** 激活且是当前地址；移动端页面栈底下预先渲染的层不算，避免替看不见的页面拉数据、弹提示、跳走 */
const onPage = computed(() => active.value && route.name === 'manage-project' && route.fullPath === router.currentRoute.value.fullPath)
const projectId = computed(() => {
    const value = route.params['projectId']
    return isProjectId(value) ? Number(value) : 0
})
const project = computed(() => projectId.value > 0 ? projects.find(projectId.value) : undefined)

onActivated(() => active.value = true)
onDeactivated(() => {
    active.value = false
    tasks.releaseCompleted()
})

/** 去排第一的项目（不含 except），没有项目去仪表盘 */
function openFirst(except = 0) {
    const first = sortProjects(projects.projects).find(({id}) => id !== except)
    goForward(first ? {name: 'manage-project', params: {projectId: first.id}} : {name: 'manage-dashboard'})
}

/** 当前项目没了：竖屏回项目列表，横屏去别的项目 */
function leave(id: number) {
    if (windowState.portrait) {
        stackBack(router, tabLocation('project'))
    } else {
        openFirst(id)
    }
}

async function load(id: number) {
    try {
        await projects.loadOne(id)
    } catch (error) {
        if (id === projectId.value && onPage.value && error instanceof ApiError && !error.handled) {
            void dialog.warning({content: error.message, onOk: () => openFirst(id)})
        }
        return
    }
    await Promise.all([columns.load(id), tasks.loadForProject(id)]).catch(error => console.warn('[project]', error))
}

watch([onPage, projectId], ([visible, id]) => {
    if (!visible) {
        return
    }
    if (id > 0) {
        void load(id)
    } else if (!windowState.portrait) {
        openFirst()
    }
}, {immediate: true})

watch(() => !!project.value, (exists, existed) => {
    if (existed && !exists && onPage.value && projectId.value > 0) {
        leave(projectId.value)
    }
})

watch(() => ownerView.scope, () => {
    if (!onPage.value || projectId.value <= 0) {
        return
    }
    if (project.value) {
        void load(projectId.value)
    } else {
        leave(projectId.value)
    }
})

let reconnectTimer: ReturnType<typeof setTimeout> | undefined
watch(() => socketState.openCount, count => {
    if (count <= 1) {
        return
    }
    clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => {
        if (onPage.value && projectId.value > 0) {
            void load(projectId.value)
        }
    }, RECONNECT_DELAY)
})
</script>

<template>
    <!-- 本层铺上与内容相同的底色：竖屏它是滚动容器（项目列表是标签页底色、看板是灰底），下拉越界时露出的颜色和标题栏一致；
         App 横屏时它让出的状态栏、底部横条也是这个颜色 -->
    <div class="flex items-start" :class="project ? 'bg-surface-2 dark:bg-bg' : windowState.portrait && 'bg-mobile-page'">
        <ProjectPanel v-if="project" :project="project" />
        <MobileProjectList v-else-if="windowState.portrait && projectId === 0" />
    </div>
</template>
