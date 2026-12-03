import path from 'node:path'
import {defineConfig} from 'vitest/config'
import vue from '@vitejs/plugin-vue'

// 不复用 vite.config.mts：那边只允许经 ./cmd 启动
// App 全屏编辑页的脚本由 vite.config.mts 的 editorPagePlugin 单独打包，测试里换成空脚本（页面本身直接测 editor-page/*.ts）
const editorPageStub = {
    name: 'editor-page-stub',
    resolveId: (id: string) => id.startsWith('virtual:editor-page/') ? `\0${id}` : null,
    load: (id: string) => id.startsWith('\0virtual:editor-page/') ? 'export default ""' : null,
}

export default defineConfig({
    plugins: [vue(), editorPageStub],
    resolve: {
        alias: {
            '@': path.resolve(import.meta.dirname, 'resources/web/src'),
            // openpgp 的轻量版只给浏览器导出，测试里用完整版（接口相同）
            'openpgp/lightweight': 'openpgp',
        },
    },
    test: {
        include: ['resources/web/src/**/*.test.ts'],
        environment: 'jsdom',
        setupFiles: ['resources/web/src/test-setup.ts'],
    },
})
