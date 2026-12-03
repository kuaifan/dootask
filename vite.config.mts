import fs from 'node:fs'
import path from 'node:path'
import {execSync} from 'node:child_process'
import {build, defineConfig, loadEnv, type Plugin, type Rolldown} from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

const root = import.meta.dirname
const argv = process.argv
const electronBuild = argv.includes('electronBuild')

// 前端入口。后端 IndexController 与 electron/build.js 按这个 key 从 manifest 取产物
const entry = 'resources/web/src/main.ts'
// 桥接页入口（浏览器里的 external 应用嵌入的 /bridge），只在网页构建里有，IndexController 按这个 key 取产物
const bridgeEntry = 'resources/web/src/bridge/main.ts'

// 只允许经 ./cmd 启动（它负责切换 debug 等准备工作）
if (!argv.includes('fromcmd')) {
    execSync(`npx ${path.resolve(root, 'cmd')} ${argv.includes('build') ? 'build' : 'dev'}`, {stdio: 'inherit'})
    process.exit()
}

/**
 * 开发模式：由 nginx 把 /__vite/ 反代到本机 vite，页面与 vite 同源，任意访问地址/代理下均可用
 * - 监听成功后写入 nginx 反代片段并 reload，同时写 public/hot 通知后端走开发资源
 * - 退出时清理并 reload
 * - HMR 客户端默认连「页面地址 + base」，经同一个 nginx 转发，无需额外配置
 */
function devProxyPlugin(env: Record<string, string>, devBase: string): Plugin {
    const hotFile = path.resolve(root, 'public/hot')
    const confFile = path.resolve(root, 'docker/nginx/site/vite-dev.conf')
    const nginxName = `dootask-nginx-${env['APP_ID']}`
    const reloadNginx = () => {
        try {
            // nginx -s reload 在配置有误时也返回成功，先 -t 校验
            execSync(`docker exec ${nginxName} sh -c "nginx -t -q && nginx -s reload"`, {stdio: 'pipe'})
            return true
        } catch (e) {
            const err = e as {stderr?: Buffer, message: string}
            console.warn(`[dev-proxy] reload ${nginxName} failed: ${String(err.stderr || err.message).trim()}`)
            return false
        }
    }
    const cleanup = () => {
        const exists = fs.existsSync(confFile)
        fs.rmSync(hotFile, {force: true})
        fs.rmSync(confFile, {force: true})
        if (exists) {
            reloadNginx()
        }
    }
    return {
        name: 'dootask-dev-proxy',
        apply: 'serve',
        configureServer(server) {
            // 浏览器经 nginx 访问应用，不直接访问 vite，替换 vite 默认打印的地址
            server.printUrls = () => {
                const {info, warn} = server.config.logger
                if (!fs.existsSync(hotFile)) {
                    warn('  > Proxy unavailable')
                    return
                }
                // 与 vite 默认输出一致：地址青色、端口加粗
                const useColor = process.stdout.isTTY && !('NO_COLOR' in process.env)
                const ansi = (open: number, close: number) => (text: string) => useColor ? `\x1b[${open}m${text}\x1b[${close}m` : text
                const cyan = ansi(36, 39), bold = ansi(1, 22)
                const appPort = env['APP_PORT']
                info(`  > Local:    ${cyan(`http://localhost:${bold(appPort)}/`)}`)
                const proxyUri = process.env['VSCODE_PROXY_URI']
                if (proxyUri && proxyUri.includes('{{port}}')) {
                    info(`  > Network:  ${cyan(proxyUri.replace(/\{\{port\}\}/g, bold(appPort)))}`)
                }
            }
            server.httpServer?.once('listening', () => {
                const address = server.httpServer?.address()
                const port = typeof address === 'object' && address ? address.port : 0
                fs.writeFileSync(confFile, [
                    `location ^~ ${devBase} {`,
                    '    proxy_http_version 1.1;',
                    '    proxy_set_header Host $host;',
                    '    proxy_set_header Upgrade $http_upgrade;',
                    '    proxy_set_header Connection $connection_upgrade;',
                    '    proxy_read_timeout 1d;',
                    '    proxy_buffering off;',
                    // vite 开发服务不压缩，手机经公网加载时尤其慢
                    '    gzip on;',
                    '    gzip_proxied any;',
                    '    gzip_min_length 1024;',
                    '    gzip_types application/javascript text/javascript text/css application/json;',
                    `    proxy_pass http://host.docker.internal:${port};`,
                    '}',
                    '',
                ].join('\n'))
                if (reloadNginx()) {
                    fs.writeFileSync(hotFile, JSON.stringify({base: devBase, port}))
                } else {
                    // 不保留无效片段，否则 nginx 容器重启时会因配置错误起不来
                    fs.rmSync(confFile, {force: true})
                }
            })
            // 修改配置后 vite 会重新加载本文件并重启服务，退出钩子挂在 globalThis 上只注册一次
            const hooked = globalThis as {__dootaskDevProxyHooked?: boolean}
            if (!hooked.__dootaskDevProxyHooked) {
                hooked.__dootaskDevProxyHooked = true
                process.on('exit', cleanup)
                for (const signal of ['SIGINT', 'SIGHUP', 'SIGTERM']) {
                    process.on(signal, () => process.exit())
                }
            }
        },
    }
}

/**
 * 前端静态资源（loading 页、图片、第三方库、地图选点页等）直接放在 public，网页构建的输出目录就是 public，不用复制
 * Electron / App 构建输出到 electron/public，按下面的清单从 public 复制过去；public 里新增前端静态目录时要补进清单
 * - js 只复制第三方库，跳过网页构建产物 js/build
 */
const STATIC_ENTRIES = ['assets', 'audio', 'css', 'images', 'js', 'tools', 'favicon.ico']

function electronStaticPlugin(): Plugin {
    const src = path.resolve(root, 'public')
    const build = path.join(src, 'js', 'build')
    let dest = ''
    return {
        name: 'dootask-electron-static',
        apply: 'build',
        configResolved(config) {
            dest = path.resolve(config.root, config.build.outDir)
        },
        buildStart() {
            for (const entry of STATIC_ENTRIES) {
                fs.cpSync(path.join(src, entry), path.join(dest, entry), {
                    recursive: true,
                    filter: file => file !== build && path.basename(file) !== '.DS_Store',
                })
            }
        },
    }
}

/**
 * App 原生全屏编辑页（第二个 WebView）的脚本：resources/web/src/editor-page/<名称>.ts 各自单独打包成一个自包含的 IIFE（样式也在里面），
 * 不依赖主应用的 chunk；网页 `import('virtual:editor-page/<名称>')` 拿到的是这段脚本的文本，拼进页面交给原生
 * - 脚本随主应用的 chunk 一起加载，App 自带的本地资源和服务器地址两种来源都一样
 * - 开发时每次请求重新打包，改了依赖的文件会通知 vite 失效
 */
function editorPagePlugin(mode: string): Plugin {
    const prefix = 'virtual:editor-page/'
    return {
        name: 'dootask-editor-page',
        resolveId(id) {
            return id.startsWith(prefix) ? `\0${id}` : null
        },
        async load(id) {
            if (!id.startsWith(`\0${prefix}`)) {
                return null
            }
            const name = id.slice(prefix.length + 1)
            const output = await build({
                configFile: false,
                root,
                mode,
                logLevel: 'warn',
                publicDir: false,
                resolve: {alias: {'@': path.resolve(root, 'resources/web/src')}},
                define: {'process.env.NODE_ENV': JSON.stringify(mode)},
                build: {
                    write: false,
                    minify: mode === 'production',
                    lib: {entry: path.resolve(root, `resources/web/src/editor-page/${name}.ts`), formats: ['iife'], name: 'editorPage'},
                },
            }) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[]
            const chunk = [output].flat().flatMap(item => item.output).find(item => item.type === 'chunk' && item.isEntry)
            if (!chunk || chunk.type !== 'chunk') {
                throw new Error(`editor page ${name}: no output`)
            }
            for (const file of chunk.moduleIds) {
                if (path.isAbsolute(file)) {
                    this.addWatchFile(file)
                }
            }
            // 拼进 <script> 时不能提前结束标签
            return `export default ${JSON.stringify(chunk.code.replace(/<\/(script|style)/gi, '<\\/$1'))}`
        },
    }
}

export default defineConfig(({command, mode}) => {
    const env = loadEnv(mode, root, '')
    const devBase = '/__vite/'

    return {
        root,
        base: command === 'serve' ? devBase : (electronBuild ? './' : '/'),
        // 不用 vite 的 publicDir：网页的输出目录本身就是 public，Electron 构建由 electronStaticPlugin 复制
        publicDir: false,
        server: {
            host: '0.0.0.0',
            port: parseInt(env['APP_DEV_PORT']) || 5173,
            strictPort: false, // 端口被占用时自动顺延，实际端口由 devProxyPlugin 同步给 nginx
            allowedHosts: true,
            watch: {
                // 项目目录按根目录锚定，不能写 **/storage/** 这类，会把 resources/web/src/storage 也忽略掉
                ignored: [
                    '**/node_modules/**',
                    ...['vendor', 'storage', 'public', 'database', 'docker', 'tests', 'language', 'electron', 'resources/app', 'resources/drawio', 'resources/fonts', 'resources/screenshots']
                        .map(dir => path.join(root, dir, '**')),
                ],
            },
        },
        resolve: {
            alias: {
                '@': path.resolve(root, 'resources/web/src'),
            },
        },
        build: {
            manifest: 'manifest.json',
            outDir: electronBuild ? 'electron/public' : 'public',
            assetsDir: 'js/build',
            emptyOutDir: false,
            rolldownOptions: {
                input: electronBuild ? entry : [entry, bridgeEntry],
            },
            chunkSizeWarningLimit: 1500,
        },
        plugins: [
            vue(),
            tailwindcss(),
            electronBuild && electronStaticPlugin(),
            devProxyPlugin(env, devBase),
            editorPagePlugin(mode),
        ],
    }
})
