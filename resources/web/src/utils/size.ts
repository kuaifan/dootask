const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']

/** 字节数转成带单位的大小，保留两位小数（如 1.50 KB） */
export function formatSize(bytes: number): string {
    if (!(bytes > 0)) {
        return '0 B'
    }
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), UNITS.length - 1)
    return `${(bytes / 1024 ** index).toFixed(2)} ${UNITS[index]}`
}
