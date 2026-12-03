/**
 * 应用窗口里外部应用页面的 preload：注入 window.__dootaskHost（协议第 2 版的 electron 通道）
 * 回给页面的消息由主进程调用 window.__dootaskReceive，见 lib/inject-host.js
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('__dootaskHost', {
    channel: 'electron',
    postMessage: message => ipcRenderer.send('injectAppMessage', String(message)),
})
