/**
 * App 原生用户资料页与建群、会议弹窗的数据（见 bridge.md「用户资料」）
 * - 资料、个性标签、共同群组、参与的项目与任务，接口与网页资料卡同源（user/extra、user/detail/api）
 * - 个性标签的增删改、认可都回完整列表，同时更新网页资料缓存
 * - 原生会议页的邀请、复制链接也经这里
 */
import {createGroup} from '@/dialog/group'
import {openDialog} from '@/dialog/open'
import {$L} from '@/i18n'
import {useSystemStore} from '@/system/settings'
import {uploadImage64} from '@/upload/image'
import {useUserBasicStore} from '@/user/basic'
import {isAiBotUser} from '@/user/bot'
import {fetchCommonDialogs, fetchWorkCounts, fetchWorkProjects, fetchWorkTasks, loadCommonDialogCount, commonDialogCounts, type WorkOwner} from '@/user/detail/api'
import {changeUserTag, fetchUserTags, useUserExtraStore, type UserTag, type UserTagList} from '@/user/extra'
import {onlineText} from '@/user/online'
import {appLanguage, useUserStore} from '@/user/store'
import {formatTaskTime, loadNativeUsers} from './data'
import {invalidParams} from './dialog-session'
import {nativeMeetingInvite, nativeMeetingJoin, nativeMeetingLink, nativeMeetingStart} from './meeting'
import {shellOpenRoute} from './shell'

interface TagParams {
    userid: unknown
    tagId?: unknown
    name?: unknown
}

function userIdOf(userid: unknown): number {
    const id = Number(userid)
    if (!(id > 0)) {
        invalidParams()
    }
    return id
}

export function nativeTag(tag: UserTag) {
    return {
        id: tag.id,
        name: tag.name,
        recognized: !!tag.recognized,
        recognitions: tag.recognition_total || 0,
        creator: tag.created_by_name || '',
        canEdit: !!tag.can_edit,
        canDelete: !!tag.can_delete,
    }
}

/** 网页资料缓存里的个性标签（认可数靠前的几个），没缓存过为空 */
export function cachedTags(userid: number) {
    return (useUserExtraStore().extras.get(userid)?.personal_tags ?? []).map(nativeTag)
}

function tagResult(userid: number, data: UserTagList, msg = '') {
    useUserExtraStore().saveTags(userid, data)
    return {list: data.list.map(nativeTag), total: data.total, msg}
}

async function changeTag(action: Parameters<typeof changeUserTag>[0], {userid, tagId, name}: TagParams, withName: boolean) {
    const id = userIdOf(userid)
    const body: Record<string, unknown> = action === 'add' ? {userid: id} : {tag_id: Number(tagId)}
    if (withName) {
        body['name'] = String(name ?? '').trim()
    }
    const {data, msg} = await changeUserTag(action, body)
    return tagResult(id, data, msg)
}

const pageOf = (page: unknown) => Number(page) > 0 ? Number(page) : 1

/** 任务身份筛选：1 负责、0 协作，其他为全部 */
const ownerOf = (owner: unknown): WorkOwner => owner === 1 || owner === 0 ? String(owner) as WorkOwner : 'all'

export function userProfileHandlers() {
    return {
        // 基本资料（缓存里有就不请求）；App 隐藏 AI 时不能和 AI 机器人聊（同网页）
        'user.profile': async ({userid}: {userid: unknown}) => {
            const id = userIdOf(userid)
            const user = await useUserBasicStore().load(id)
            if (!user) {
                throw new Error($L('用户不存在'))
            }
            const self = id === useUserStore().userId
            return {
                userid: id,
                self,
                nickname: user.nickname || '',
                userimg: user.userimg || '',
                bot: !!user.bot,
                ai: isAiBotUser(user),
                online: onlineText(user, useUserStore().userId),
                profession: user.profession || '',
                department: user.department_name || '',
                email: user.email || '',
                tel: String(user['tel'] ?? ''),
                chat: !self && !(useSystemStore().appAiHidden && isAiBotUser(user)),
                language: appLanguage(),
            }
        },
        // 要另外请求的部分：生日、简介、个性标签、共同群组数，works 为能否看其项目与任务
        'user.profileMore': async ({userid}: {userid: unknown}) => {
            const id = userIdOf(userid)
            const [extra] = await Promise.all([
                useUserExtraStore().load(id, true).catch(() => null),
                loadCommonDialogCount(id).catch(() => undefined),
            ])
            return {
                birthday: extra?.birthday || '',
                introduction: extra?.introduction || '',
                tags: (extra?.personal_tags ?? []).map(nativeTag),
                tagTotal: extra?.personal_tags_total || 0,
                groups: commonDialogCounts.get(id) ?? 0,
                works: !!extra?.works_visible,
            }
        },
        'user.tags': async ({userid}: {userid: unknown}) => {
            const id = userIdOf(userid)
            return tagResult(id, await fetchUserTags(id))
        },
        'user.tagAdd': (params: TagParams) => changeTag('add', params, true),
        'user.tagUpdate': (params: TagParams) => changeTag('update', params, true),
        'user.tagDelete': (params: TagParams) => changeTag('delete', params, false),
        'user.tagRecognize': (params: TagParams) => changeTag('recognize', params, false),
        // 共同群组（自己则为我的群组）
        'user.groups': async ({userid, page}: {userid: unknown, page?: unknown}) => {
            const data = await fetchCommonDialogs(userIdOf(userid), pageOf(page))
            return {
                list: data.data.map(dialog => ({id: dialog.id, name: dialog.name || '', avatar: dialog.avatar || '', groupType: dialog.group_type || '', people: dialog.people || 0})),
                hasMore: !!data.next_page_url,
            }
        },
        'user.workCounts': async ({userid, owner}: {userid: unknown, owner?: unknown}) => {
            const data = await fetchWorkCounts(userIdOf(userid), ownerOf(owner))
            return {project: data.project || 0, todo: data.todo || 0, done: data.done || 0}
        },
        'user.workProjects': async ({userid, page}: {userid: unknown, page?: unknown}) => {
            const data = await fetchWorkProjects(userIdOf(userid), pageOf(page))
            return {
                list: data.data.map(project => ({
                    id: project.id,
                    name: project.name || '',
                    role: project.owner === 1 ? 'owner' : project.owner === 2 ? 'deputy' : 'member',
                    taskDone: project.task_complete || 0,
                    taskTotal: project.task_num || 0,
                })),
                hasMore: !!data.next_page_url,
            }
        },
        'user.workTasks': async ({userid, done, owner, page}: {userid: unknown, done?: unknown, owner?: unknown, page?: unknown}) => {
            const data = await fetchWorkTasks(userIdOf(userid), done ? 'done' : 'todo', ownerOf(owner), pageOf(page))
            return {
                list: data.data.map(task => ({
                    id: task.id,
                    name: task.name || '',
                    complete: !!task.complete_at,
                    flowName: task.flow_item_name || '',
                    flowStatus: task.flow_item_status || '',
                    flowColor: task.flow_item_color || '',
                    owner: task.owner === 1,
                    project: task.project_name || '',
                    end: task.end_at ? formatTaskTime(task.end_at) : '',
                    overdue: !!task.overdue,
                })),
                hasMore: !!data.next_page_url,
            }
        },
        // 项目页在原生页上面叠一层 H5
        'user.openProject': ({projectId}: {projectId: unknown}) => ({leave: shellOpenRoute({name: 'manage-project', params: {projectId: Number(projectId)}})}),
        'user.openDialog': async ({dialogId}: {dialogId: unknown}) => {
            await openDialog(Number(dialogId))
            return true
        },
        // 自己总在群里；image64 为带前缀的头像，可空
        'user.createGroup': async ({userids, name, image64}: {userids?: unknown, name?: unknown, image64?: unknown}) => {
            const ids = [...new Set([useUserStore().userId, ...(Array.isArray(userids) ? userids.map(Number) : [])])].filter(id => id > 0)
            const avatar = image64 ? (await uploadImage64(String(image64), {width: 512, height: 512, whcut: 'cover'})).path : ''
            const {dialog, msg} = await createGroup(ids, String(name ?? '').trim(), avatar)
            return {dialogId: dialog.id, msg}
        },
        'user.self': async () => (await loadNativeUsers([useUserStore().userId]))[0] ?? null,
        'user.basics': ({userids}: {userids?: unknown}) => loadNativeUsers(Array.isArray(userids) ? userids.map(Number) : []),
        'user.meetingStart': nativeMeetingStart,
        'user.meetingJoin': nativeMeetingJoin,
        'user.meetingInvite': nativeMeetingInvite,
        'user.meetingLink': nativeMeetingLink,
    }
}
