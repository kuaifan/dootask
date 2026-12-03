/**
 * 分享链接访客的 sharekey：没登录时所有接口请求头都带上（api-setup 读取），由会议表单设置
 */
let current = ''

export function setMeetingSharekey(sharekey: string): void {
    current = sharekey
}

export function meetingSharekey(): string {
    return current
}
