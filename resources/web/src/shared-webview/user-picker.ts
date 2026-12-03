/**
 * App 原生人员选择页的数据（见 bridge.md「人员选择」）：最近联系、部门与项目、成员分页、搜索
 * - 与网页 UserSelect 同一套来源（user/select），App 隐藏 AI 时不列 AI 机器人
 * - 列表里的人都是 {userid, nickname, userimg, bot, ai, sub, az, self}
 */
import {get} from '@/api/client'
import {useDialogStore} from '@/dialog/store'
import type {Dialog} from '@/dialog/types'
import {$L} from '@/i18n'
import {useSystemStore} from '@/system/settings'
import {useUserBasicStore} from '@/user/basic'
import {isAiBotUser} from '@/user/bot'
import {fetchMemberPage, fetchTeamProjects, searchMembers, type MemberKeys} from '@/user/select/data'
import {flattenDepartments, recentRows, userRow, type DepartmentData, type SearchUser} from '@/user/select/items'
import {useUserStore} from '@/user/store'
import {dialogAvatar} from './dialog-info'

function visibleUsers(list: SearchUser[]): SearchUser[] {
    const basics = useUserBasicStore()
    list.forEach(user => basics.save(user))
    return useSystemStore().appAiHidden ? list.filter(user => !isAiBotUser(user)) : list
}

export function pickerUser(user: SearchUser) {
    const row = userRow(user)
    return {
        userid: user.userid,
        nickname: row.name,
        userimg: String(user['userimg'] ?? ''),
        bot: !!user.bot,
        ai: isAiBotUser(user),
        sub: row.sub,
        az: row.az ?? '',
        self: user.userid === useUserStore().userId,
    }
}

/** 选人范围 {projectId, noProjectId, dialogId} 转成 users/search 的 keys（同网页 UserSelect） */
function scopeKeys(scope: unknown): MemberKeys {
    const {projectId, noProjectId, dialogId} = scope as Record<string, unknown>
    return Object.fromEntries(Object.entries({project_id: projectId, no_project_id: noProjectId, dialog_id: dialogId}).filter(([, id]) => Number(id) > 0).map(([name, id]) => [name, Number(id)]))
}

/** 单聊为对方，群为 {dialogId, ...}（match 为原生搜群用的名字与拼音） */
export function pickerRecent(dialog: Dialog) {
    if (dialog.type === 'group') {
        return {
            dialogId: dialog.id,
            name: dialog.name || '',
            avatar: dialogAvatar(dialog),
            groupType: dialog.group_type || 'default',
            people: dialog.people || 0,
            match: `${dialog.name || ''} ${dialog.pinyin || ''}`.toLowerCase(),
        }
    }
    const userid = dialog.dialog_user!.userid
    return {
        userid,
        nickname: dialog.name || '',
        userimg: dialogAvatar(dialog),
        bot: !!dialog.bot,
        ai: isAiBotUser(dialog),
        sub: dialog.email || '',
        az: '',
        self: userid === useUserStore().userId,
    }
}

export function userPickerHandlers() {
    return {
        // 按置顶、待办、最近消息排序；humans 不列机器人；target 为 dialogs（转发、发送任务）时群也列出，groups（群投票、群接龙）时只列群
        'picker.recents': ({humans, target}: {humans?: unknown, target?: unknown}) => {
            const list = useDialogStore().dialogs
            const byKey = new Map(list.map(dialog => [dialog.type === 'group' ? `d:${dialog.id}` : dialog.dialog_user?.userid, dialog]))
            const rows = recentRows(list, {hideAiBot: useSystemStore().appAiHidden, onlyGroup: target === 'groups', showBot: !humans, showDialog: target === 'dialogs' || target === 'groups'})
            return rows.map(row => pickerRecent(byKey.get(row.key)!))
        },
        // total 为全部成员数（在职、不含机器人，与 picker.members 同口径）
        'picker.sources': async () => {
            const [{data}, projects] = await Promise.all([get<DepartmentData>('contacts/departments'), fetchTeamProjects()])
            return {
                total: data.total || 0,
                departments: flattenDepartments(data, $L('默认部门')).map(({id, name, level, count, ids}) => ({id, name, level, count, ids})),
                projects: projects.map(({id, name, userid_list}) => ({id, name: name || '', userids: userid_list || []})),
            }
        },
        // departments 为部门 ID（含下级），projectId 为项目，scope 为选人范围（网页 UserSelect 的项目 / 会话范围），都不给为全部成员
        'picker.members': async ({departments, projectId, scope, page}: {departments?: unknown, projectId?: unknown, scope?: unknown, page?: unknown}) => {
            const keys: MemberKeys = Array.isArray(departments)
                ? {departments: departments.map(Number).join(',')}
                : scope ? scopeKeys(scope) : Number(projectId) > 0 ? {project_id: Number(projectId)} : {}
            const data = await fetchMemberPage(keys, Number(page) > 0 ? Number(page) : 1)
            return {list: visibleUsers(data.data).map(pickerUser), page: data.current_page, last: data.last_page, total: data.total}
        },
        // showDisable 时含离职成员，scope 同 picker.members
        'picker.search': async ({key, humans, showDisable, scope}: {key?: unknown, humans?: unknown, showDisable?: unknown, scope?: unknown}) =>
            visibleUsers(await searchMembers({...scope ? scopeKeys(scope) : {}, bot: humans ? 0 : 2, disable: showDisable ? 2 : 0}, String(key ?? '').trim())).map(pickerUser),
    }
}
