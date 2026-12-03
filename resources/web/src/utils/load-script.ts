/**
 * 用 <script> 标签加载脚本，同一地址只加载一次
 */
const loaded = new Map<string, Promise<void>>()

export function loadScript(url: string): Promise<void> {
    let task = loaded.get(url)
    if (!task) {
        task = new Promise<void>((resolve, reject) => {
            const script = document.createElement('script')
            script.src = url
            script.async = false
            script.onload = () => resolve()
            script.onerror = () => {
                loaded.delete(url)
                script.remove()
                reject(new Error(`Failed to load script: ${url}`))
            }
            document.head.appendChild(script)
        })
        loaded.set(url, task)
    }
    return task
}
