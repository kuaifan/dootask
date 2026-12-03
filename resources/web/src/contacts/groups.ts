/**
 * 通讯录的分组规则：字母分组（搜索时本地过滤）、部门树分组
 */
import type {UserBasic} from '@/user/basic'

export interface Contact extends UserBasic {
    /** 姓名首字母 */
    az?: string
    pinyin?: string
    /** 服务端给的身份标签（部门负责人、系统管理员等，已翻译） */
    tags?: string[]
}

export interface Department {
    id: number
    name: string
    owner_userid: number
    /** 层级，0 为顶级 */
    level: number
    /** 含下级部门的人数 */
    total_count: number
}

export interface DepartmentTree {
    /** 按树的先序排好 */
    departments: Department[]
    /** 没有部门的人数 */
    no_department_count: number
    total: number
}

export interface ContactGroup {
    key: string
    title: string
    list: Contact[]
    /** 部门视图才有 */
    department?: Department
    expanded?: boolean
    loading?: boolean
}

/** "默认部门"（没有部门的人）的 id */
export const DEFAULT_DEPARTMENT = 0

const includes = (text: string | undefined, key: string) => !!text && text.toLowerCase().includes(key.toLowerCase())

/** 本地搜索：邮箱、昵称、职位、拼音 */
export function matchContact(user: Contact, key: string): boolean {
    return includes(`${user.email ?? ''} ${user.nickname ?? ''} ${user.profession ?? ''} ${user.pinyin ?? ''}`, key)
}

/** 按首字母分组（保持原顺序，同一人只出现一次）；搜索时匹配到的职位追加为标签 */
export function groupByLetter(users: readonly Contact[], key: string): ContactGroup[] {
    const groups = new Map<string, ContactGroup>()
    const seen = new Set<number>()
    for (const user of users) {
        if (seen.has(user.userid)) {
            continue
        }
        seen.add(user.userid)
        const letter = user.az ? user.az.toUpperCase() : '#'
        const item = key && includes(user.profession, key) ? {...user, tags: [...user.tags ?? [], user.profession!]} : user
        const group = groups.get(letter)
        if (group) {
            group.list.push(item)
        } else {
            groups.set(letter, {key: letter, title: letter, list: [item]})
        }
    }
    return [...groups.values()]
}

/**
 * 部门分组：收起的部门不列出下级；部门负责人排最前
 * 有没有部门的人时追加"默认部门"
 */
export function groupByDepartment(
    tree: DepartmentTree,
    expanded: ReadonlySet<number>,
    members: ReadonlyMap<number, {list: Contact[], loading: boolean}>,
    defaultName: string,
): ContactGroup[] {
    const departments = [...tree.departments]
    if (tree.no_department_count > 0) {
        departments.push({id: DEFAULT_DEPARTMENT, name: defaultName, owner_userid: 0, level: 0, total_count: tree.no_department_count})
    }
    const groups: ContactGroup[] = []
    let collapsedLevel: number | null = null
    for (const department of departments) {
        if (collapsedLevel !== null && department.level > collapsedLevel) {
            continue
        }
        const open = expanded.has(department.id)
        collapsedLevel = open ? null : department.level
        const state = members.get(department.id)
        let list = open && state ? state.list : []
        if (department.owner_userid > 0) {
            list = [...list.filter(({userid}) => userid === department.owner_userid), ...list.filter(({userid}) => userid !== department.owner_userid)]
        }
        groups.push({
            key: `department-${department.id}`,
            title: department.name,
            list,
            department,
            expanded: open,
            loading: open && !!state?.loading,
        })
    }
    return groups
}

/** 首次加载部门时展开哪些：顶级部门；没有任何部门时展开默认部门 */
export function initialExpanded(tree: DepartmentTree): number[] {
    if (tree.departments.length === 0) {
        return [DEFAULT_DEPARTMENT]
    }
    return tree.departments.filter(({level}) => level === 0).map(({id}) => id)
}

/** 按 userid 合并：已有的替换，没有的追加 */
export function upsertContacts(list: readonly Contact[], incoming: readonly Contact[]): Contact[] {
    const result = [...list]
    const index = new Map(result.map((user, i) => [user.userid, i]))
    for (const user of incoming) {
        const i = index.get(user.userid)
        if (i === undefined) {
            index.set(user.userid, result.length)
            result.push(user)
        } else {
            result[i] = user
        }
    }
    return result
}
