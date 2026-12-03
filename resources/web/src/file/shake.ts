/**
 * 文件列表里要抖动高亮的文件（全局搜索点文件结果时设置，文件页读取），600ms 后清掉
 */
import {ref} from 'vue'

const SHAKE_TIME = 600

export const shakeFileId = ref(0)

let timer: ReturnType<typeof setTimeout> | undefined

export function shakeFile(id: number): void {
    shakeFileId.value = id
    clearTimeout(timer)
    timer = setTimeout(() => {
        shakeFileId.value = 0
    }, SHAKE_TIME)
}
