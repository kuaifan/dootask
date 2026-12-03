/**
 * 文件页右下角的列表面板：上传列表、打包列表同一时间只显示一个，开始上传 / 打包时切到对应的那个
 */
import {ref} from 'vue'

export type FilePanel = 'upload' | 'pack'

export const filePanel = ref<FilePanel | null>(null)
