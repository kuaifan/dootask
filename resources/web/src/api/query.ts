/**
 * GET 参数序列化，规则与后端（PHP 解析 a[]=1、a[b]=1）对应：
 * - 数组：a[]=1&a[]=2；数组里的对象：a[0][b]=1
 * - 嵌套对象：a[b]=1
 * - null：a=；空字符串：a；undefined：跳过
 */
export function serializeQuery(data: Record<string, unknown>, parents: string[] = []): string {
    const name = (key: string) => {
        if (parents.length === 0) {
            return encodeURIComponent(key)
        }
        const [first, ...rest] = parents
        return first + [...rest, key].map(part => `[${encodeURIComponent(part)}]`).join('')
    }
    const parts: string[] = []
    for (const [key, value] of Object.entries(data)) {
        if (Array.isArray(value)) {
            value.forEach((item, index) => {
                if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
                    parts.push(serializeQuery(item as Record<string, unknown>, [...parents, key, String(index)]))
                } else {
                    parts.push(`${name(key)}[]=${encodeURIComponent(String(item))}`)
                }
            })
        } else if (value === null) {
            parts.push(`${name(key)}=`)
        } else if (typeof value === 'object') {
            parts.push(serializeQuery(value as Record<string, unknown>, [...parents, key]))
        } else if (value === '') {
            parts.push(name(key))
        } else if (value !== undefined) {
            parts.push(`${name(key)}=${encodeURIComponent(String(value))}`)
        }
    }
    return parts.filter(Boolean).join('&')
}
