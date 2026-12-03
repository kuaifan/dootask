/**
 * 入会 uid 还原用户 ID，与后端 Meeting::agoraUid 一致：成员为 userid × 1000 + 随机数，访客从 40 亿起（返回 0，资料走 users/meeting/tourist）
 */
const TOURIST_MIN = 4_000_000_000
const USER_SPAN = 1000

export function meetingUserid(uid: unknown): number {
    const value = Number.parseInt(String(uid), 10) || 0
    return value >= TOURIST_MIN ? 0 : Math.floor(value / USER_SPAN)
}
