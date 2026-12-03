/**
 * 收藏（任务、项目、文件、消息共用）：查询是否已收藏、切换收藏、修改备注
 * - 收藏成功的提示带"修改备注"按钮；取消收藏只提示
 */
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'

export type FavoriteType = 'task' | 'project' | 'file' | 'message'

interface FavoriteState {
    favorited: boolean
    remark?: string
}

/** 是否已收藏；查询失败时当作没收藏 */
export async function checkFavorite(type: FavoriteType, id: number): Promise<boolean> {
    try {
        const {data} = await get<FavoriteState>('users/favorite/check', {type, id})
        return !!data.favorited
    } catch (error) {
        console.warn('[favorite]', error)
        return false
    }
}

/** 切换收藏，返回切换后的状态；失败时弹错误并返回 null */
export async function toggleFavorite(type: FavoriteType, id: number): Promise<boolean | null> {
    try {
        const {data, msg} = await post<FavoriteState>('users/favorite/toggle', {type, id})
        if (data.favorited) {
            toast.success(msg, {label: $L('修改备注'), onClick: () => editFavoriteRemark(type, id, data.remark ?? '')})
        } else {
            toast.success(msg)
        }
        return !!data.favorited
    } catch (error) {
        alertApiError(error)
        return null
    }
}

/** 弹窗修改收藏备注，保存成功后回调新备注 */
export function editFavoriteRemark(type: FavoriteType, id: number, remark: string, onSaved?: (remark: string) => void): void {
    void dialog.input({
        title: $L('修改备注'),
        placeholder: $L('请输入修改备注'),
        okText: $L('保存'),
        value: remark,
        autofocus: true,
        onOk: async value => {
            const next = value.trim()
            if (!next) {
                throw $L('请输入修改备注')
            }
            const {msg} = await post('users/favorite/remark', {type, id, remark: next})
            onSaved?.(next)
            return msg || $L('操作成功')
        },
    })
}
