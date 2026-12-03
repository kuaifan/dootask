/**
 * App 应用页胶囊「···」顶部的应用条（见 bridge.md「应用条」microApp.*）：胶囊由原生画，列表规则同网页（microapp/switcher.ts）
 * - microApp.switcher：原生传当前应用和它那边正在运行的应用，这里补上最近打开的、图标
 * - microApp.open：打开最近打开的应用（正在运行的原生自己切回，不经这里）
 */
import {openMicroApp} from '@/microapp/host'
import {switcherApps, type RunningApp} from '@/microapp/switcher'

interface NativeRunningApp {
    name?: unknown
    title?: unknown
    lastOpenAt?: unknown
}

function runningApp(item: NativeRunningApp): RunningApp {
    const name = String(item.name ?? '')
    const split = name.indexOf(':')
    return {
        name,
        id: split > 0 ? name.slice(0, split) : name,
        key: split > 0 ? name.slice(split + 1) : '',
        title: String(item.title ?? ''),
        lastOpenAt: Number(item.lastOpenAt) || 0,
    }
}

export function microAppHandlers() {
    return {
        'microApp.switcher': ({current, running}: {current?: unknown, running?: unknown}) => switcherApps(
            Array.isArray(running) ? running.map(item => runningApp(item as NativeRunningApp)).filter(app => app.name) : [],
            String(current ?? ''),
        ),
        'microApp.open': ({id, key}: {id?: unknown, key?: unknown}) => {
            void openMicroApp({id: String(id ?? ''), key: String(key ?? '')})
            return true
        },
    }
}
