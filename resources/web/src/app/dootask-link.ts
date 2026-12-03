/**
 * dootask:// 协议链接的打开（消息渲染、AI 回复、App 原生会话页共用）
 * - dootask://link/<id>：页面深链，见 deep-links.ts
 * - dootask://task/<id> 或 dootask://task/<项目ID>/<任务ID>：打开任务
 * - dootask://project/<id>：打开项目
 * - dootask://file/<id>：数字 ID 跳到文件列表并抖动高亮；base64 分享码打开文件预览
 * - dootask://contact/<用户ID>：和他单聊
 * - dootask://message/<会话ID>[/<消息ID>]：打开会话（并定位到消息）
 */
import type {RouteLocationRaw} from 'vue-router'
import {get} from '@/api/client'
import {apiUrl} from '@/platform/url'
import {shakeFile} from '@/file/shake'
import {runCommand} from '@/shell/commands'
import {deepLinkRoute, isDeepLinkId} from './deep-links'
import {goForward} from './navigation'
import {openWindow} from './open'

export type DootaskLinkType = 'link' | 'task' | 'project' | 'file' | 'contact' | 'message'

export interface DootaskLinkOptions {
    /** 跳转网页路由，默认 goForward（App 原生页里由调用方改为叠层打开） */
    navigate?: (route: RouteLocationRaw) => void
    /** 打开前调用（如关掉当前弹窗） */
    beforeNavigate?: (type: DootaskLinkType) => void
    /** 打开文件分享码，默认内置窗口打开单文件页 */
    openFileCode?: (code: string) => void
}

/** 返回是否跳转了网页路由（调用方据此决定要不要关掉自己） */
export function openDootaskLink(href: string, {navigate = route => goForward(route), beforeNavigate, openFileCode}: DootaskLinkOptions = {}): boolean {
    const deepLink = href.match(/^dootask:\/\/link\/([a-z_]+)$/)
    if (deepLink) {
        const id = deepLink[1]!
        if (!isDeepLinkId(id)) {
            return false
        }
        beforeNavigate?.('link')
        navigate(deepLinkRoute(id))
        return true
    }

    const match = href.match(/^dootask:\/\/(\w+)\/([^/]+)(?:\/(\d+))?$/)
    if (!match) {
        return false
    }
    const [, type, id = '', second] = match
    const numId = /^\d+$/.test(id) ? Number(id) : 0
    const numId2 = Number(second ?? 0)

    switch (type) {
        case 'task':
            beforeNavigate?.('task')
            runCommand('task.open', numId2 > 0 ? numId2 : numId)
            return false

        case 'project':
            beforeNavigate?.('project')
            navigate({name: 'manage-project', params: {projectId: numId}})
            return true

        case 'file':
            if (!numId) {
                if (openFileCode) {
                    openFileCode(id)
                } else {
                    openWindow(apiUrl(`../single/file/${id}`))
                }
                return false
            }
            beforeNavigate?.('file')
            openFileLocation(numId, navigate)
            return true

        case 'contact':
            beforeNavigate?.('contact')
            runCommand('dialog.openUser', numId)
            return false

        case 'message':
            beforeNavigate?.('message')
            if (numId2) {
                runCommand('dialog.locate', {dialogId: numId, msgId: numId2})
            } else {
                runCommand('dialog.open', numId)
            }
            return false
    }
    return false
}

/** 定位文件：查 file/one 拿到所在文件夹 pid 再跳进对应文件夹并抖动，查不到退回根目录 */
function openFileLocation(id: number, navigate: (route: RouteLocationRaw) => void): void {
    const go = (pid: number) => {
        navigate(pid > 0 ? {name: 'manage-file', params: {folderId: pid}} : {name: 'manage-file'})
        shakeFile(id)
    }
    void get<{pid?: number}>('file/one', {id})
        .then(({data}) => go(Number(data?.pid) || 0))
        .catch(() => go(0))
}
