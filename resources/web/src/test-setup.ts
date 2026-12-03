// 单元测试环境：模拟页面启动时注入的系统信息
// node 环境的测试（如加解密）没有 window
if (typeof window !== 'undefined') {
    window.systemInfo = {
        title: 'DooTask',
        loginLogo: '',
        debug: 'no',
        version: '1.0.0',
        origin: 'http://localhost:3000/',
        homeUrl: null,
        apiUrl: null,
    }
    // jsdom 没有 matchMedia（主题模块加载时就要读系统深浅色）
    window.matchMedia ??= (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
    })
}
