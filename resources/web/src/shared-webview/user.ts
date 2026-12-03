/**
 * App 共享 WebView 里改开原生页的用户入口：资料页（userProfile）、建群（groupCreate）、新会议（meetingCreate）、加入会议（meetingJoin）
 * - 都只在竖屏、安装包带对应原生页时生效，返回 false 时调用方继续用网页弹窗
 * - 资料页的首屏数据：缓存里的头像、名字
 */
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import {registerShellPreload, shellOpenNative} from './shell'

/** 原生页用的用户基本信息（bridge.md userProfile preload） */
export interface NativeUser {
    userid: number
    nickname: string
    userimg: string
    bot: boolean
}

export function toNativeUser(userid: number): NativeUser | null {
    const user = useUserBasicStore().users.get(userid)
    return user ? {userid: user.userid, nickname: user.nickname || '', userimg: user.userimg || '', bot: !!user.bot} : null
}

/** 预选的成员：去重、去掉自己（自己总在群里 / 会里），逗号分隔 */
export function otherUserIds(userids: readonly number[]): string {
    const self = useUserStore().userId
    return [...new Set(userids.map(Number))].filter(id => id > 0 && id !== self).join(',')
}

export function setupSharedWebViewUser(): void {
    registerShellPreload<{userid: string}>('userProfile', ({userid}) => toNativeUser(Number(userid)))
}

export function openNativeUser(userid: number): boolean {
    return shellOpenNative('userProfile', {userid})
}

export function openNativeCreateGroup(userids: readonly number[] = []): boolean {
    return shellOpenNative('groupCreate', {userids: otherUserIds(userids)})
}

export function openNativeMeeting(userids: readonly number[] = []): boolean {
    return shellOpenNative('meetingCreate', {self: useUserStore().userId, userids: otherUserIds(userids)})
}

/** meetingid 为会议链接、消息卡片带来的频道 ID（原生只读显示），没有时在原生弹窗里填 */
export function openNativeMeetingJoin(meetingid = ''): boolean {
    return shellOpenNative('meetingJoin', meetingid ? {meetingid} : {})
}
