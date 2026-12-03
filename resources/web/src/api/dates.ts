const pad = (value: number) => String(value).padStart(2, '0')

/**
 * 本地时间格式 YYYY-MM-DD HH:mm:ss，接口里的时间参数统一用这个格式
 */
export function formatDateTime(date: Date): string {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
        + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function isDateLike(value: object): value is {toDate(): Date} {
    return typeof (value as {toDate?: unknown}).toDate === 'function'
}

/**
 * 把参数里的 Date（以及 dayjs 这类带 toDate() 的对象）转成接口时间格式，其余原样保留
 */
export function serializeDates<T>(value: T): T {
    if (value instanceof Date) {
        return formatDateTime(value) as T
    }
    if (Array.isArray(value)) {
        return value.map(serializeDates) as T
    }
    if (value !== null && typeof value === 'object') {
        if (isDateLike(value)) {
            return formatDateTime(value.toDate()) as T
        }
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializeDates(item)])) as T
    }
    return value
}
