/**
 * 用户扩展资料（users/extra）：生日、地址、简介、个性标签前 10 个和总数、能否查看项目与任务
 * - 内存缓存 30 秒，force 时重新拉；个性标签变化后用 saveTags 改缓存
 */
import {defineStore} from 'pinia'
import {reactive} from 'vue'
import {get, post} from '@/api/client'

export interface UserTag {
    id: number
    user_id: number
    name: string
    created_by: number
    created_by_name: string
    recognition_total: number
    recognized: boolean
    can_edit: boolean
    can_delete: boolean
}

/** 标签接口的返回：全部、前 10 个、总数 */
export interface UserTagList {
    list: UserTag[]
    top: UserTag[]
    total: number
}

export interface UserExtra {
    userid: number
    birthday: string | null
    address: string | null
    introduction: string | null
    personal_tags: UserTag[]
    personal_tags_total: number
    works_visible: boolean
}

const FRESH_MS = 30_000

export const useUserExtraStore = defineStore('userExtra', () => {
    const extras = reactive(new Map<number, UserExtra>())
    const fetchedAt = new Map<number, number>()

    async function load(userid: number, force = false): Promise<UserExtra> {
        const cached = extras.get(userid)
        if (cached && !force && Date.now() - (fetchedAt.get(userid) ?? 0) < FRESH_MS) {
            return cached
        }
        const {data} = await get<UserExtra>('users/extra', {userid})
        extras.set(userid, data)
        fetchedAt.set(userid, Date.now())
        return extras.get(userid)!
    }

    function saveTags(userid: number, {top, total}: UserTagList) {
        const extra = extras.get(userid)
        if (extra) {
            extra.personal_tags = top
            extra.personal_tags_total = total
        }
    }

    return {extras, load, saveTags}
})

export async function fetchUserTags(userid: number): Promise<UserTagList> {
    return (await get<UserTagList>('users/tags/lists', {userid})).data
}

/** 增删改、认可：返回最新列表和提示 */
export async function changeUserTag(action: 'add' | 'update' | 'delete' | 'recognize', data: Record<string, unknown>): Promise<{data: UserTagList, msg: string}> {
    return post<UserTagList>(`users/tags/${action}`, data)
}
