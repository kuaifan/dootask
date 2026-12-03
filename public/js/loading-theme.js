// 首屏脚本：在样式与应用代码加载前先按主题设置 data-theme，避免深色下首屏闪白（之后由 $A.dark 接管）
let themeName = window.localStorage.getItem('__system:themeConf__')
if (!['dark', 'light'].includes(themeName)) {
    let isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    themeName = isDark ? 'dark' : 'light'
}
if (themeName === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark')
    document.documentElement.style.colorScheme = 'dark'
}
// App 应用窗口（原生注入了 __dootaskAppWindow）：加载状态由原生显示，首屏不显示 PAGE LOADING
if (window.__dootaskAppWindow) {
    document.documentElement.setAttribute('data-app-window', '')
}
