/**
 * 是否本机地址。Electron 和 App 内置资源都从 localhost 加载
 */
export function isLocalHost(url: string | URL): boolean {
    try {
        return new URL(url).hostname === 'localhost'
    } catch {
        return false
    }
}
