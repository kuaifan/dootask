/** AI 记下的用户偏好 / 事实（api/memory/*，只操作本人的） */
import {post} from '@/api/client'

export async function deleteMemory(id: number): Promise<void> {
    await post('memory/delete', {id})
}
