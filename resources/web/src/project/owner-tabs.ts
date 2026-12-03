/**
 * 项目列表的「我的项目 / 负责人视角」切换（侧栏和移动端项目列表共用）
 * - 只在负责人视角开启时出现；关闭时回到「我的项目」、不过滤
 * - 当前 Tab 没有项目时自动切到第一个有项目的 Tab
 */
import {computed, ref, toValue, watch, type MaybeRefOrGetter} from 'vue'
import {$L} from '@/i18n'
import {useOwnerViewStore} from './owner-view'
import type {Project} from './store'

export type OwnerTab = 'mine' | 'readonly'

export interface OwnerTabItem {
    type: OwnerTab
    label: string
    count: number
}

/** 项目属于哪个 Tab */
export function ownerTabOf(project: Pick<Project, 'department_readonly'>): OwnerTab {
    return project.department_readonly ? 'readonly' : 'mine'
}

export function useOwnerTabs(source: MaybeRefOrGetter<readonly Project[]>) {
    const ownerView = useOwnerViewStore()
    const tab = ref<OwnerTab>('mine')
    const visible = computed(() => ownerView.enabled)

    const tabs = computed<OwnerTabItem[]>(() => {
        const list = toValue(source)
        const readonly = list.filter(item => item.department_readonly).length
        return [
            {type: 'mine', label: $L('我的项目'), count: list.length - readonly},
            {type: 'readonly', label: $L('负责人视角'), count: readonly},
        ]
    })

    const projects = computed(() => {
        const list = toValue(source)
        return visible.value ? list.filter(item => ownerTabOf(item) === tab.value) : [...list]
    })

    watch([visible, tabs], ([show, items]) => {
        if (!show) {
            tab.value = 'mine'
            return
        }
        if (!items.find(item => item.type === tab.value)?.count) {
            const first = items.find(item => item.count > 0)
            if (first) {
                tab.value = first.type
            }
        }
    }, {immediate: true})

    return {tab, visible, tabs, projects}
}
