/**
 * 打包下载任务（列表面板的显示见 panel.ts）
 * - 任务按名称对上 WebSocket file/compress 推送的进度；进度至少显示 1%，到 100% 为完成（完成后可点链接下载）
 * - 接口返回前就到的进度先记下，任务加入时补上
 * - 同一时间只打包一个
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {onSocket} from '@/realtime/socket'
import {filePanel} from './panel'

export interface PackTask {
    name: string
    url: string
    percent: number
}

export const usePackStore = defineStore('file-pack', () => {
    const tasks = ref<PackTask[]>([])
    const early = new Map<string, number>()

    const packing = computed(() => tasks.value.some(task => task.percent < 100))

    function add({name, url}: {name: string, url: string}) {
        tasks.value.push({name, url, percent: Math.max(1, early.get(name) ?? 0)})
        early.delete(name)
        filePanel.value = 'pack'
    }

    function progress(name: string, value: number) {
        const task = tasks.value.find(item => item.name === name)
        if (!task) {
            early.set(name, value)
        } else if (task.percent < 100) {
            task.percent = Math.min(100, Math.max(1, value))
        }
    }

    function remove(task: PackTask) {
        tasks.value = tasks.value.filter(item => item !== task)
    }

    function clearFinished() {
        tasks.value = tasks.value.filter(task => task.percent < 100)
        filePanel.value = null
    }

    return {tasks, packing, add, progress, remove, clearFinished}
})

onSocket('file', message => {
    if (message.action === 'compress') {
        usePackStore().progress(message.data.name, Number(message.data.progress) || 0)
    }
})
