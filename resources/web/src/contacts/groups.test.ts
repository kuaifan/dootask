import {describe, expect, it} from 'vitest'
import {groupByDepartment, groupByLetter, initialExpanded, matchContact, upsertContacts, type Contact, type Department, type DepartmentTree} from './groups'

const u = (userid: number, extra: Partial<Contact> = {}): Contact => ({userid, nickname: `用户${userid}`, ...extra})
const dept = (id: number, level: number, extra: Partial<Department> = {}): Department => ({id, name: `部门${id}`, owner_userid: 0, level, total_count: 1, ...extra})
const tree = (departments: Department[], noDepartment = 0): DepartmentTree => ({departments, no_department_count: noDepartment, total: 10})

describe('按字母', () => {
    it('按首字母分组，没有首字母的归到 #，同一人只出现一次', () => {
        const groups = groupByLetter([u(1, {az: 'a'}), u(2, {az: 'B'}), u(3, {az: 'a'}), u(4), u(1, {az: 'a'})], '')
        expect(groups.map(({title, list}) => [title, list.map(({userid}) => userid)])).toEqual([['A', [1, 3]], ['B', [2]], ['#', [4]]])
    })

    it('搜索命中职位时把职位追加为标签', () => {
        const [group] = groupByLetter([u(1, {az: 'A', profession: '产品经理', tags: ['部门负责人']})], '产品')
        expect(group!.list[0]!.tags).toEqual(['部门负责人', '产品经理'])
    })

    it('本地搜索匹配邮箱、昵称、职位、拼音，不分大小写', () => {
        expect(matchContact(u(1, {email: 'Leo@x.com'}), 'leo')).toBe(true)
        expect(matchContact(u(1, {pinyin: 'zhangsan'}), 'ZhangS')).toBe(true)
        expect(matchContact(u(1, {profession: '设计'}), '设计')).toBe(true)
        expect(matchContact(u(1), '不存在')).toBe(false)
    })
})

describe('按部门', () => {
    const departments = [dept(1, 0, {owner_userid: 3}), dept(2, 1), dept(3, 2), dept(4, 0)]

    it('收起的部门不列出下级；负责人排最前；有没部门的人时追加默认部门', () => {
        const members = new Map([[1, {list: [u(2), u(3)], loading: false}], [4, {list: [u(5)], loading: true}]])
        const groups = groupByDepartment(tree(departments, 2), new Set([1, 4]), members, '默认部门')
        expect(groups.map(({key}) => key)).toEqual(['department-1', 'department-2', 'department-4', 'department-0'])
        expect(groups[0]!.list.map(({userid}) => userid)).toEqual([3, 2])
        expect(groups[1]!.list).toEqual([])
        expect(groups[2]!.loading).toBe(true)
        expect(groups[3]).toMatchObject({title: '默认部门', expanded: false, department: {total_count: 2}})
    })

    it('展开的下级部门继续列出它的下级', () => {
        const groups = groupByDepartment(tree(departments), new Set([1, 2]), new Map(), '默认部门')
        expect(groups.map(({key}) => key)).toEqual(['department-1', 'department-2', 'department-3', 'department-4'])
    })

    it('首次展开顶级部门；没有部门时展开默认部门', () => {
        expect(initialExpanded(tree(departments))).toEqual([1, 4])
        expect(initialExpanded(tree([]))).toEqual([0])
    })
})

describe('增量合并', () => {
    it('已有的替换，没有的追加', () => {
        const list = upsertContacts([u(1), u(2)], [u(2, {nickname: '新名字'}), u(3)])
        expect(list.map(({userid, nickname}) => [userid, nickname])).toEqual([[1, '用户1'], [2, '新名字'], [3, '用户3']])
    })
})
