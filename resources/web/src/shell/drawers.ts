/**
 * 主框架的抽屉：工作报告、收藏、最近打开、团队管理、所有项目、投诉管理、已归档项目、签到管理、我的机器人、在线会议
 * - 同一时间只开一个；内容组件由各领域登记，主框架只管入口和容器
 */
import {markRaw, ref, shallowReactive, type Component} from 'vue'

export type DrawerName = 'report' | 'favorite' | 'recent' | 'team' | 'allProject' | 'complaint' | 'archived' | 'checkin' | 'mybot' | 'meeting'

/** 抽屉宽度（像素）：团队管理表格列多，宽一些；签到管理是表单，窄一些 */
export const DRAWER_SIZES: Record<DrawerName, number> = {
    report: 1200,
    favorite: 1200,
    recent: 1200,
    team: 1380,
    allProject: 1200,
    complaint: 1200,
    archived: 1200,
    checkin: 500,
    mybot: 720,
    meeting: 720,
}

const contents = shallowReactive(new Map<DrawerName, Component>())

/** 当前打开的抽屉 */
export const openDrawer = ref<DrawerName | null>(null)
/** 打开时带的参数（如工作报告打开哪个标签） */
export const drawerParams = ref<Record<string, unknown>>({})

export function showDrawer(name: DrawerName, params: Record<string, unknown> = {}): void {
    drawerParams.value = params
    openDrawer.value = name
}

export function closeDrawer(): void {
    openDrawer.value = null
}

/** 登记抽屉内容 */
export function registerDrawer(name: DrawerName, component: Component): void {
    contents.set(name, markRaw(component))
}

export function drawerContent(name: DrawerName): Component | undefined {
    return contents.get(name)
}
