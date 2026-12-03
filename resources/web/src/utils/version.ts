/**
 * 比较版本号（逐段按数字比，缺的段当 0；开头的 v 忽略）：大于返回 1，小于返回 -1，相同返回 0
 */
export function compareVersion(a: string, b: string): -1 | 0 | 1 {
    const parse = (version: string) => version.trim().replace(/^v/i, '').split('.').map(part => parseInt(part, 10) || 0)
    const left = parse(a)
    const right = parse(b)
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
        const diff = (left[i] ?? 0) - (right[i] ?? 0)
        if (diff !== 0) {
            return diff > 0 ? 1 : -1
        }
    }
    return 0
}
