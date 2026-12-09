/**
 * 部门树（users/department/list 返回平铺列表，按 parent_id 组织）
 * - departmentTree：按树形顺序（先序）展开，每项带层级（顶层为 0）和"上级 - 下级"路径
 * - withParents：选了子部门时补上它的所有上级部门
 */

export interface Department {
    id: number
    name: string
    parent_id: number
}

export type DepartmentNode<T extends Department = Department> = T & {
    /** 层级，顶层为 0 */
    depth: number
    /** "上级 - 下级" */
    label: string
}

export function departmentTree<T extends Department>(list: readonly T[]): DepartmentNode<T>[] {
    const result: DepartmentNode<T>[] = []
    const walk = (parentId: number, chains: string[]) => {
        for (const item of list) {
            if (item.parent_id === parentId) {
                const names = [...chains, item.name]
                result.push({...item, depth: chains.length, label: names.join(' - ')})
                walk(item.id, names)
            }
        }
    }
    walk(0, [])
    return result
}

/** 补上所选部门的所有上级部门，按 ID 升序；没有新增时原样返回 */
export function withParents(ids: readonly number[], list: readonly Department[]): number[] {
    const parents = new Map(list.map(item => [item.id, item.parent_id]))
    const selected = new Set(ids)
    for (const id of ids) {
        let parent = parents.get(id) ?? 0
        while (parent > 0 && !selected.has(parent)) {
            selected.add(parent)
            parent = parents.get(parent) ?? 0
        }
    }
    return selected.size === ids.length ? [...ids] : [...selected].sort((a, b) => a - b)
}

/** 找出所选部门中尚未选中的上级部门（按 list 顺序返回） */
export function missingParents<T extends Department>(ids: readonly number[], list: readonly T[]): T[] {
    const parents = new Map(list.map(item => [item.id, item.parent_id]))
    const selected = new Set(ids)
    const missing = new Set<number>()
    for (const id of ids) {
        let parent = parents.get(id) ?? 0
        while (parent > 0 && !selected.has(parent) && !missing.has(parent)) {
            missing.add(parent)
            parent = parents.get(parent) ?? 0
        }
    }
    return missing.size > 0 ? list.filter(item => missing.has(item.id)) : []
}
