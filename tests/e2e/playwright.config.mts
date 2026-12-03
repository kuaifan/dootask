/**
 * 关键流程的 Playwright 用例：连真实服务器在本地跑，不进 CI
 * - 运行：npm run test:e2e（先保证站点能打开，比如已经在跑 ./cmd dev）
 * - 账号和地址从环境变量读，也可以写进同目录不提交的 .env：
 *   E2E_EMAIL、E2E_PASSWORD（必填），E2E_BASE_URL（默认 http://localhost:2222）
 * - 先跑「登录」并保存登录态（含 IndexedDB），其余用例复用
 */
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {defineConfig, devices} from '@playwright/test'

const dir = path.dirname(fileURLToPath(import.meta.url))
const envFile = path.join(dir, '.env')
if (fs.existsSync(envFile)) {
    process.loadEnvFile(envFile)
}

const AUTH_FILE = path.join(dir, '.auth/state.json')

export default defineConfig({
    testDir: dir,
    outputDir: path.join(dir, '../playwright-results/e2e/artifacts'),
    reporter: [['list'], ['html', {outputFolder: path.join(dir, '../playwright-results/e2e/report'), open: 'never'}]],
    // 用例共用一个测试项目和群，按顺序跑
    workers: 1,
    timeout: 60_000,
    expect: {timeout: 10_000},
    use: {
        baseURL: process.env.E2E_BASE_URL || 'http://localhost:2222',
        locale: 'zh-CN',
        actionTimeout: 10_000,
        navigationTimeout: 30_000,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [
        {name: 'login', testMatch: /login\.setup\.ts/, use: {...devices['Desktop Chrome']}},
        {name: 'desktop', testMatch: /desktop\/.*\.spec\.ts/, dependencies: ['login'], use: {...devices['Desktop Chrome'], storageState: AUTH_FILE}},
        {name: 'mobile', testMatch: /mobile\/.*\.spec\.ts/, dependencies: ['login'], use: {...devices['Pixel 7'], storageState: AUTH_FILE}},
    ],
})
