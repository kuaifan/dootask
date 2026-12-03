/**
 * 项目列表的排序、搜索（纯函数，侧边栏和项目页共用）
 */
import type {Project} from './store'

/** 置顶在前（置顶时间新的在前）→ 自定义排序 → ID 倒序 */
export function sortProjects(projects: readonly Project[]): Project[] {
    return [...projects].sort((a, b) => {
        if (a.top_at !== b.top_at && (a.top_at || b.top_at)) {
            return (b.top_at ? Date.parse(b.top_at.replace(/-/g, '/')) : 0) - (a.top_at ? Date.parse(a.top_at.replace(/-/g, '/')) : 0)
        }
        const as = typeof a.sort === 'number' ? a.sort : Number.MAX_SAFE_INTEGER
        const bs = typeof b.sort === 'number' ? b.sort : Number.MAX_SAFE_INTEGER
        if (as !== bs) {
            return as - bs
        }
        return b.id - a.id
    })
}

/** 名称或描述包含关键词（不区分大小写） */
export function filterProjects(projects: readonly Project[], keyword: string): Project[] {
    const key = keyword.trim().toLowerCase()
    if (!key) {
        return [...projects]
    }
    return projects.filter(item => `${item.name} ${item.desc ?? ''}`.toLowerCase().includes(key))
}

/** 可往里加 / 移任务的项目：未归档、非负责人视角只读 */
export function writableProjects(projects: readonly Project[]): Project[] {
    return projects.filter(item => !item.archived_at && !item.department_readonly)
}
