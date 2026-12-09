import {beforeEach, describe, expect, it, vi} from 'vitest'
import {post} from '@/api/client'
import {
    addMac,
    departmentAvatar,
    departmentForm,
    diffIds,
    emptyFilter,
    filterKeys,
    managedDepartmentIds,
    parentDisabled,
    removeMac,
    saveDepartment,
    saveTeamUser,
    type TeamDepartmentNode,
    type TeamUser,
    userDepartments,
    userEditForm,
    userEditPayload,
    userMenuItems,
} from './team'

vi.mock('@/i18n', () => ({$L: (text: string, ...args: unknown[]) => args.reduce<string>((s, arg) => s.replace('(*)', String(arg)), text)}))
vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
    post: vi.fn(),
}))

const node = (id: number, parent_id: number, depth: number, extra: Partial<TeamDepartmentNode> = {}): TeamDepartmentNode => ({
    id,
    name: `D${id}`,
    parent_id,
    depth,
    label: `D${id}`,
    owner_userid: 0,
    deputy_userids: [],
    dialog_id: 0,
    ...extra,
})

const user = (extra: Partial<TeamUser> = {}): TeamUser => ({
    userid: 5,
    email: 'a@b.c',
    email_verity: 1,
    identity: [],
    tel: null,
    nickname: 'Ann',
    nickname_original: 'Ann',
    profession: null,
    department: [],
    line_at: null,
    disable_at: null,
    ...extra,
})

beforeEach(() => {
    vi.mocked(post).mockReset()
})

describe('部门', () => {
    it('上级部门不可选：第 3 层、自己、自己的直接下级', () => {
        expect(parentDisabled(node(1, 0, 0), 0)).toBe(false)
        expect(parentDisabled(node(3, 2, 2), 0)).toBe(true)
        expect(parentDisabled(node(1, 0, 0), 1)).toBe(true)
        expect(parentDisabled(node(2, 1, 1), 1)).toBe(true)
        expect(parentDisabled(node(2, 1, 1), 9)).toBe(false)
    })

    it('头像：负责人优先，否则第一个管理员', () => {
        expect(departmentAvatar(node(1, 0, 0, {owner_userid: 7, deputy_userids: [8, 9]}))).toEqual({userid: 7, owner: true, more: 2})
        expect(departmentAvatar(node(1, 0, 0, {deputy_userids: [8, 9]}))).toEqual({userid: 8, owner: false, more: 1})
        expect(departmentAvatar(node(1, 0, 0))).toEqual({userid: 0, owner: false, more: 0})
    })

    it('增减对比', () => {
        expect(diffIds([1, 2], [2, 3])).toEqual({add: [3], del: [1]})
    })

    it('新建用返回的 id 提交管理员增减，失败的原因收集起来', async () => {
        vi.mocked(post)
            .mockResolvedValueOnce({data: {id: 42}, msg: '新建成功'})
            .mockResolvedValueOnce({data: null, msg: ''})
            .mockRejectedValueOnce(new Error('不能添加'))
        const form = {...departmentForm({parent_id: 3}), name: 'X', deputy_userids: [8, 9]}
        const result = await saveDepartment(form, [])
        expect(result).toEqual({msg: '新建成功', errors: ['不能添加']})
        expect(vi.mocked(post).mock.calls[0]![1]).toMatchObject({id: 0, parent_id: 3, owner_userid: 0, dialog_group: 'new'})
        expect(vi.mocked(post).mock.calls[1]).toEqual(['users/department/adddeputy', {id: 42, userid: 8}])
    })

    it('修改时不带群组设置，并提交 keep_old_owner 与 deldeputy 的 keep_member', async () => {
        vi.mocked(post).mockResolvedValue({data: null, msg: '保存成功'})
        const form = {...departmentForm(node(4, 0, 0, {deputy_userids: [1]})), deputy_userids: [], keep_old_owner: false, keep_removed_deputies: false}
        await saveDepartment(form, [1])
        expect(vi.mocked(post).mock.calls).toHaveLength(2)
        expect(vi.mocked(post).mock.calls[0]![1]).not.toHaveProperty('dialog_group')
        expect(vi.mocked(post).mock.calls[0]![1]).toMatchObject({keep_old_owner: 0})
        expect(vi.mocked(post).mock.calls[1]).toEqual(['users/department/deldeputy', {id: 4, userid: 1, keep_member: 0}])
    })
})

describe('成员', () => {
    it('筛选：去掉空值和另一种模式的项，选了部门时带上', () => {
        const filter = {...emptyFilter(), key: 'a', email_verity: 'yes' as const, checkin_face: 'no' as const}
        expect(filterKeys(filter, false, -1)).toEqual({key: 'a', email_verity: 'yes'})
        expect(filterKeys(filter, true, 0)).toEqual({key: 'a', checkin_face: 'no', department: 0})
    })

    it('所在部门按 ID 升序，找不到的忽略', () => {
        const nodes = [node(3, 0, 0), node(1, 0, 0)]
        expect(userDepartments(user({department: [3, 1, 9]}), nodes).map(item => item.id)).toEqual([1, 3])
    })

    it('菜单随身份切换', () => {
        const commands = (u: TeamUser) => userMenuItems(u).map(item => item.command)
        expect(commands(user())).toEqual(['dialog', 'setadmin', 'settemp', 'clearverity', 'edit', 'setdisable', 'delete'])
        expect(commands(user({identity: ['admin', 'temp', 'disable'], email_verity: 0}))).toEqual(['dialog', 'clearadmin', 'cleartemp', 'setverity', 'edit', 'cleardisable', 'delete'])
    })

    it('MAC 列表删空时补一行', () => {
        expect(removeMac([{mac: 'a', remark: ''}], 0)).toEqual([{mac: '', remark: ''}])
        expect(addMac([])).toHaveLength(1)
    })
})

describe('编辑用户', () => {
    it('只带变化的字段，部门总是带；简介没载入时不提交', () => {
        const u = user({tel: '123', department: [2]})
        const form = {...userEditForm(u), tel: '456', introduction: 'hi'}
        expect(userEditPayload(u, form, null)).toEqual({userid: 5, type: 'department', department: [2], tel: '456'})
        expect(userEditPayload(u, form, '')).toMatchObject({introduction: 'hi'})
        expect(userEditPayload(u, {...form, password: 'x', changepass: false}, 'hi')).toMatchObject({password: 'x', changepass: 0})
    })

    it('筛选出成员担任负责人或部门管理员的部门（锁定不可移出）', () => {
        const nodes = [
            node(1, 0, 0, {owner_userid: 5}),
            node(2, 1, 1, {owner_userid: 9, deputy_userids: [5, 8]}),
            node(3, 0, 0, {owner_userid: 9, deputy_userids: [8]}),
        ]
        expect(managedDepartmentIds(5, nodes)).toEqual([1, 2])
        expect(managedDepartmentIds(9, nodes)).toEqual([2, 3])
        expect(managedDepartmentIds(99, nodes)).toEqual([])
    })

    it('签到模式：人脸有变化才提交，MAC 去掉空行', async () => {
        vi.mocked(post).mockResolvedValue({data: null, msg: ''})
        const u = user({checkin_face: 'f.png', checkin_macs: []})
        const form = {...userEditForm(u), checkin_macs: [{mac: 'aa', remark: ''}, {mac: ' ', remark: 'x'}]}
        await saveTeamUser(u, form, '', true)
        const types = vi.mocked(post).mock.calls.map(call => (call[1] as {type: string}).type)
        expect(types).toEqual(['department', 'checkin_macs'])
        expect(vi.mocked(post).mock.calls[1]![1]).toMatchObject({checkin_macs: [{mac: 'aa', remark: ''}]})
    })
})
