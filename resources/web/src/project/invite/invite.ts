/**
 * 加入项目（被邀请方）：按邀请码拉项目信息、加入；路由页和站内弹窗共用
 */
import {ref} from 'vue'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {goForward} from '@/app/navigation'
import type {Project} from '../store'

interface InviteInfo {
    already: boolean
    project: Project
}

export function useProjectInvite() {
    const loading = ref(false)
    const joining = ref(false)
    const already = ref(false)
    /** 邀请地址无效时为 null */
    const project = ref<Project | null>(null)
    let code = ''

    async function load(value: string) {
        code = value
        loading.value = true
        already.value = false
        project.value = null
        try {
            const {data} = await get<InviteInfo>('project/invite/info', {code})
            already.value = !!data.already
            project.value = data.project?.id > 0 ? data.project : null
        } catch {
            project.value = null
        } finally {
            loading.value = false
        }
    }

    function goProject() {
        if (project.value) {
            goForward({name: 'manage-project', params: {projectId: project.value.id}})
        }
    }

    /** 加入成功返回 true（已跳到项目） */
    async function join(): Promise<boolean> {
        joining.value = true
        try {
            const {data} = await get<InviteInfo>('project/invite/join', {code})
            already.value = !!data.already
            project.value = data.project
            goProject()
            return true
        } catch (error) {
            alertApiError(error)
            return false
        } finally {
            joining.value = false
        }
    }

    return {loading, joining, already, project, load, join, goProject}
}
