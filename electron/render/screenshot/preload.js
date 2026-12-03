const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('screenshotApi', {
    onStart(callback) {
        ipcRenderer.on('screenshot:start', (_event, payload) => callback(payload));
    },
    isMac: process.platform === 'darwin',
    onText(callback) {
        ipcRenderer.on('screenshot:text', (_event, text) => callback(text));
    },
    readyToShow(seq) {
        ipcRenderer.send('screenshot:ready-to-show', seq);
    },
    fallbackCapture(params) {
        return ipcRenderer.invoke('screenshot:fallback-capture', params);
    },
    confirm(pngUint8Array) {
        ipcRenderer.send('screenshot:confirm', pngUint8Array);
    },
    save(pngUint8Array) {
        ipcRenderer.send('screenshot:save', pngUint8Array);
    },
    copyText(text, close = false) {
        ipcRenderer.send('screenshot:copy-text', { text, close });
    },
    cancel() {
        ipcRenderer.send('screenshot:cancel');
    },
});
