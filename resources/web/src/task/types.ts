/**
 * 任务数据（project/task/lists、project/task/one 等接口返回，用到哪个字段再登记类型）
 */
import type {Placement} from '@/ui/popper'

export interface Task {
    id: number
    /** 主任务为 0 */
    parent_id: number
    project_id: number
    column_id: number
    /** 任务群聊，没开过为 0 */
    dialog_id?: number
    name: string
    color?: string | null
    desc?: string | null
    start_at?: string | null
    end_at?: string | null
    complete_at?: string | null
    archived_at?: string | null
    archived_userid?: number | null
    userid?: number
    /** 1 项目人员可见、2 任务人员可见、3 指定成员可见 */
    visibility?: number
    p_level?: number
    p_name?: string | null
    p_color?: string | null
    sort?: number
    /** 重复周期 */
    loop?: string | null
    loop_at?: string | null
    created_at?: string
    updated_at?: string
    /** 工作流状态，名称已从 "status|name|color" 拆开 */
    flow_item_id?: number
    flow_item_name?: string | null
    flow_item_status?: string | null
    flow_item_color?: string | null
    file_num?: number
    msg_num?: number
    sub_num?: number
    sub_complete?: number
    percent?: number
    /** 今天到期（服务端算，跨天后由本地每分钟补算） */
    today?: boolean
    /** 已超期（同上） */
    overdue?: boolean
    /** 我是负责人：1 是 */
    owner?: number
    /** 我是协助人 */
    assist?: number | boolean
    task_tag?: TaskTag[]
    /** 负责人（owner=1）和协助人 */
    task_user?: TaskUser[]
    /** 自定义字段值（field_id -> value） */
    custom_fields?: Record<string, unknown>
    [key: string]: unknown
}

export interface TaskTag {
    id?: number
    name: string
    color?: string | null
}

export interface TaskUser {
    /** 记录 ID（先加入的在前） */
    id?: number
    userid: number
    /** 1 负责人、0 协助人 */
    owner: number
}

/** 接口在任务数据里附带的刷新标记：改了任务后哪些关联数据要重新拉 */
export interface TaskUpdateMarking {
    is_update_maintask?: boolean
    is_update_project?: boolean
    is_update_content?: boolean
    is_update_subtask?: boolean
}

export type TaskPatch = Partial<Task> & {id: number, update_marking?: TaskUpdateMarking | unknown}

/** 任务详细描述（project/task/content） */
export interface TaskContent {
    task_id: number
    content?: string
    [key: string]: unknown
}

/** 任务附件（project/task/files） */
export interface TaskFile {
    id: number
    task_id: number
    name: string
    size: number
    ext: string
    path: string
    thumb?: string
    userid?: number
    created_at?: string
    [key: string]: unknown
}

/** 新建任务的预设（命令 task.add）：没给的按默认（当前 / 上次用的项目和列表、默认优先级） */
export interface TaskAddPreset {
    project_id?: number
    column_id?: number
    name?: string
    /** 任务描述 HTML（如从消息新建任务） */
    content?: string
    /** [开始, 结束]（'YYYY-MM-DD HH:mm'） */
    times?: string[]
    owner?: number[]
    p_level?: number
    p_name?: string
    p_color?: string
    /** 弹窗关闭后调用（如日历上拖出的时间块要清掉） */
    onClose?: () => void
}

/** 任务操作菜单（命令 task.operation）：在 target 处弹出，再点同一个元素收起 */
export interface TaskOperationRequest {
    target: Element
    task: Task
    /** 状态按这个项目的工作流选（移动 / 复制任务时的目标项目），默认任务所在项目 */
    projectId?: number
    /** 显示背景色，默认显示 */
    colors?: boolean
    /** 显示收藏、发送、归档、移动、升主任务、删除等操作项，默认显示；false 时只列状态（AI 卡片里的任务） */
    operations?: boolean
    /** 显示收藏、发送、归档等操作并直接调接口改；false 时只选状态，选的结果交给 onUpdate，不调接口 */
    actions?: boolean
    /** 勾完成前先把任务留在原位置（列表里完成的任务不立即消失） */
    keepCompleted?: boolean
    placement?: Placement
    /** 改成功后为接口返回的任务；actions=false 时为选中的改动 */
    onUpdate?: (data: TaskChange) => void
}

/** 改任务状态 / 颜色的改动：complete_at 为完成时间，false 为标记未完成 */
export interface TaskChange {
    task_id?: number
    flow_item_id?: number
    flow_item_name?: string | null
    flow_item_status?: string | null
    flow_item_color?: string | null
    color?: string | null
    complete_at?: string | false | null
}
