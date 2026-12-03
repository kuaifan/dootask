/**
 * 机器人判断（纯函数）
 */

/** AI 机器人的邮箱：ai-xxx@bot.system */
const AI_BOT_EMAIL = /^ai-[^@]+@bot\.system$/

/** AI 助手（AI 员工的总入口）的账号邮箱 */
const ASSISTANT_EMAIL = 'ai-dooai@bot.system'

/** AI 员工的账号邮箱（在系统设置 → AI 员工管理，不走系统机器人资料接口） */
const AI_EMPLOYEE_EMAIL = /^ai-employee-[^@]+@bot\.system$/

/** AI 机器人账号 */
export function isAiBotUser(user: {bot?: unknown, email?: unknown}): boolean {
    return !!user.bot && typeof user.email === 'string' && AI_BOT_EMAIL.test(user.email)
}

/** AI 助手账号 */
export function isAssistantUser(user: {bot?: unknown, email?: unknown}): boolean {
    return !!user.bot && user.email === ASSISTANT_EMAIL
}

/** AI 员工账号（不含 AI 助手） */
export function isAiEmployeeUser(user: {bot?: unknown, email?: unknown}): boolean {
    return !!user.bot && typeof user.email === 'string' && AI_EMPLOYEE_EMAIL.test(user.email)
}
