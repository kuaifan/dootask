/**
 * 项目工作流：一个项目最多一个工作流，工作流由若干状态组成
 * - 新建的工作流和状态用负数 ID，保存后服务端换成正式 ID
 * - 改动只在本地，点保存才提交；比较与加载时的快照判断有没有改过
 */
import {get, post} from '@/api/client'
import {$L} from '@/i18n'
import type {FlowStatus} from '@/task/flow-tone'

/** add 添加模式、replace 流转模式、merge 剔除模式 */
export type FlowUserType = 'add' | 'replace' | 'merge'

export interface FlowState {
    id: number
    name: string
    status: FlowStatus
    color?: string | null
    /** 能转到的状态 ID（升序） */
    turns: number[]
    /** 状态负责人 */
    userids: number[]
    usertype: FlowUserType
    /** 1 时仅任务负责人和项目管理员可以改到这个状态 */
    userlimit: 0 | 1
    /** 关联列表：流转到这个状态时任务移到这个列表，0 不关联 */
    columnid: number
    sort?: number
}

export interface Workflow {
    id: number
    name: string
    project_flow_item: FlowState[]
}

export const STATUS_KEYS: readonly FlowStatus[] = ['start', 'progress', 'test', 'end']

export const randomId = (min: number, max: number) => -Math.floor(min + Math.random() * (max - min))

function state(id: number, name: string, status: FlowStatus, turns: number[], color?: string): FlowState {
    return {id, name, status, color, turns: [...turns], userids: [], usertype: 'add', userlimit: 0, columnid: 0}
}

/** 创建工作流时的默认状态：待处理、进行中、待测试、已完成、已取消（名称按当前语言），彼此都能互转 */
export function defaultWorkflow(id: number): Workflow {
    const ids = [-10, -11, -12, -13, -14]
    return {
        id,
        name: 'Default',
        project_flow_item: [
            state(-10, $L('待处理'), 'start', ids),
            state(-11, $L('进行中'), 'progress', ids),
            state(-12, $L('待测试'), 'test', ids),
            state(-13, $L('已完成'), 'end', ids),
            // eslint-disable-next-line local/no-hardcoded-color -- 同旧版默认数据，存到服务端的状态颜色
            state(-14, $L('已取消'), 'end', ids, '#999999'),
        ],
    }
}

/** 加一个状态：默认结束状态，能转到所有已有状态，已有状态也都能转到它 */
export function addState(items: FlowState[], name: string, id: number): void {
    const ids = items.map(item => item.id)
    items.forEach(item => item.turns.push(id))
    items.push(state(id, name, 'end', [...ids, id]))
}

/** 删一个状态，别的状态也不再转到它 */
export function removeState(items: FlowState[], id: number): void {
    const index = items.findIndex(item => item.id === id)
    if (index > -1) {
        items.splice(index, 1)
    }
    items.forEach(item => {
        item.turns = item.turns.filter(turn => turn !== id)
    })
}

export const sortTurns = (turns: number[]) => [...turns].sort((a, b) => a - b)

export const snapshot = (items: FlowState[]) => JSON.stringify(items)

export type FlowRule
    = | {type: 'owner', state: FlowState}
        | {type: 'limit', state: FlowState}
        | {type: 'column', state: FlowState, column: string}

/** 规则摘要：每个状态依次看状态负责人、限制负责人、关联列表（列表已不存在的不算） */
export function flowRules(items: readonly FlowState[], columns: ReadonlyMap<number, string>): FlowRule[] {
    return items.flatMap(item => {
        const rules: FlowRule[] = []
        if (item.userids.length > 0) {
            rules.push({type: 'owner', state: item})
        }
        if (item.userlimit === 1) {
            rules.push({type: 'limit', state: item})
        }
        const column = item.columnid ? columns.get(item.columnid) : undefined
        if (column) {
            rules.push({type: 'column', state: item, column})
        }
        return rules
    })
}

export async function loadWorkflows(projectId: number): Promise<Workflow[]> {
    const {data} = await get<Workflow[]>('project/flow/list', {project_id: projectId})
    return data
}

/** 保存一个工作流（按当前顺序写 sort） */
export async function saveWorkflow(projectId: number, flow: Workflow): Promise<{data: Workflow, msg: string}> {
    const flows = flow.project_flow_item.map((item, sort) => ({...item, sort}))
    return post<Workflow>('project/flow/save', {project_id: projectId, flows})
}

export async function deleteWorkflow(projectId: number): Promise<string> {
    const {msg} = await get('project/flow/delete', {project_id: projectId})
    return msg
}
