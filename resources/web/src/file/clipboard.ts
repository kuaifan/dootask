/**
 * 剪切中的文件（跨文件夹保留：移动端每层文件夹是一个页面，剪切后进到别的文件夹再粘贴）
 * 粘贴、切换板块、开始多选时清空
 */
import {ref} from 'vue'

export const shearIds = ref<number[]>([])
