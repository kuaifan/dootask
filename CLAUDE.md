## 项目概述

Laravel 13 (LaravelS/Swoole, PHP 8.4) + Vue 3（TypeScript、Vite、Pinia、Tailwind CSS v4，源码在 `resources/web/src/`）+ Electron。开源任务/项目管理系统。

## 开发命令

所有命令通过 `./cmd` 脚本执行（不要直接运行 `php artisan` 等）：

- `./cmd artisan ...` / `./cmd composer ...` / `./cmd php ...` — PHP 相关命令

### AI 不要主动执行的命令

以下命令仅由用户人工触发，AI 不要主动跑——包括"任务完成后 sanity check"、"看下能不能编译"等场景：

- `./cmd dev` — 用户已自行运行 dev server，改完会自己 reload；AI 再跑会争抢进程
- `./cmd prod` / `./cmd build` — 发版才用，走 `/release` 流程

前端代码改动只做 Edit/Write，不要为了"验证"启动 dev server。用户明确说"跑一下 / 出包"时除外。

### 质量门禁（改完代码必须自查，CI 同步在跑，见 .github/workflows/tests.yml）

- `./cmd composer stan` — phpstan（level 1 + baseline，存量已封存，新增错误必须清零）
- `npm run lint` — ESLint（error 必须为 0，检查 `resources/web/`、`tests/e2e/` 和根目录配置）
- `npm run typecheck` — vue-tsc 类型检查
- `npm test` — Vitest 单元测试
- `npm run check:lang` — 校验前端 `$L()` 字面量是否已登记到 `language/original-web.txt`
- 改动控制器 public 方法或路由后跑 `./cmd artisan doc:api-map` 重新生成对照表
- `npm run test:e2e` — 关键流程 Playwright 用例（连本地服务器，不进 CI；帐号写在不提交的 `tests/e2e/.env`），改到登录、发消息、建任务、文件上传、移动端页面栈时跑

## 代码检索地图（先查表，再 grep）

- API URL ↔ 控制器方法对照：`routes/api-map.md`（生成式文件，勿手改）
- 前端路由表（手写）：`resources/web/src/app/router.ts`
- 跨领域的全局命令（新建任务、创建群组、打开任务等，命令名和参数类型集中登记）：`resources/web/src/shell/commands.ts`，`registerCommand` 登记、`runCommand` 触发；前端不用全局事件总线
- WebSocket 推送处理：各领域用 `onSocket(type, ...)` 登记（`resources/web/src/realtime/socket.ts`）
- 前端目录按业务领域划分（`project/`、`task/`、`dialog/`、`file/`……），共用部分在 `ui/`（Doo 组件、弹窗、提示）、`platform/`（浏览器 / Electron / App 差异）、`api/`、`utils/`

## 架构增量规则（只约束新增代码，存量"动到哪迁到哪"）

- **巨型文件冻结**：不再往 `ProjectController`、`UsersController`、`DialogController`、`app/Module/Base.php` 新增方法/函数；新功能领域开新控制器或新模块文件（动态路由天然支持多控制器）
- **业务编排归层**：跨模型的业务流程写在 `app/Module/`（或 `app/Services/`），模型只保留数据访问与自身状态变更；Swoole Task 只做投递与调用，不直接编排业务
- **配置读取**：业务代码禁止直接 `env()`，统一走 `config()`（项目自有配置集中在 `config/dootask.php`）

## Gotchas

### LaravelS/Swoole

- **避免在静态属性、单例、全局变量中存储请求级状态**——请求间共享进程，会导致数据串联和内存泄漏
  - 要存请求级状态，用 `RequestContext::save('key', $value)` / `RequestContext::get('key')`（参考 `User::authInfo()` 的用法，见 `app/Services/RequestContext.php`）
- 构造函数、服务提供者、`boot()` 方法不会在每个请求重新执行
- 配置/路由变更需要 `./cmd php restart` 或容器重启才能生效
- 长生命周期逻辑（WebSocket、定时器）应复用现有模式，避免阻塞协程/事件循环

### 后端

- **非 REST 路由**：API 控制器（继承 `InvokeController`）在 `routes/web.php` 按资源注册路由，URL 段映射为控制器方法（如 `api/project/lists` → `lists()`，带 action 则用双下划线：`api/project/invite/join` → `invite__join()`）
  - 路由最多两段：方法名最多一个双下划线（`method__action`），不支持 `method__action__xxx`（无对应路由，访问 404）
- **响应格式**：统一使用 `Base::retSuccess($msg, $data)` / `Base::retError($msg)`，返回 `{"ret": 1, "msg": "...", "data": {...}}`——不要用 `response()->json()`
- 业务异常通过 `App\Exceptions\ApiException` 抛出，不要用通用 Exception
- 模型继承 `AbstractModel`，使用 `Model::createInstance($params)` 创建——不要用 `new Model()` 或 `Model::create()`
- 认证使用 `Doo::userId()`——不要用 `auth()->user()`
- 参数校验在控制器方法中手动进行——不要创建 FormRequest 类
- 异步任务使用 Swoole Task（`app/Tasks/`）——不要用 Laravel Queue
- `app/Module/` 存放跨控制器/跨模型的业务逻辑（非标准 Laravel 目录）
- 所有表结构变更必须通过 Laravel migration，禁止直接改库

### 前端

- 接口请求用 `@/api/client` 的 `get` / `post`（带返回类型，统一处理 `ret/msg/data` 和报错），按领域封装成请求函数，不要直接 axios/fetch
- 服务端数据按领域存进 Pinia store，WebSocket 推送直接更新 store，不引入请求缓存库
- 依赖全部显式 import（Doo 组件全局注册是唯一例外）；平台差异走 `platform/` 适配层，业务代码里不判断平台
- 弹窗、提示用 `@/ui/dialog` 的 `dialog`、`@/ui/toast` 的 `toast` / `notice`，**文字由调用方用 `$L()` 翻译好再传入**（这样 `check:lang` 才扫得到）
- 样式用 Tailwind 工具类，颜色只用主题 token（写死颜色会被 lint 拦截），优先用标准刻度类
- 前端静态文件（图片、第三方库、loading 页等）直接放 `public/` 并入库；Electron / App 构建按 `vite.config.mts` 的 `STATIC_ENTRIES` 从 `public/` 复制，新增顶层目录要登记进去

### 国际化

- 新增用户可见文本须追加原文（简体中文）到：前端 `language/original-web.txt`，后端 `language/original-api.txt`（去重）
- 前端翻译用 `import {$L} from '@/i18n'` 后 `$L("文本")`，动态值用 `(*)` 占位：`$L('共(*)条', n)`——禁止拼接翻译
- 单字或短词因上下文不同可能产生歧义时，使用 `[lower_snake_case].原文` 上下文键，例如 `$L('[weekday].一')`、`$L('[task_unit].个')`；前缀只参与翻译查找，界面仍显示原文。此类键须完整登记到 `original-web.txt`，且 `translate.json` 的 `zh` 必须填写去除前缀后的原文；普通键的 `zh` 仍留空

## ai-kb 同步规则

`resources/ai-kb/` 是产品内 AI 助手 RAG 检索的功能知识库（目录结构、写作规范、索引机制见其 `README.md` 与 `_schema/`）。

- **同步时机**：改动用户可见的功能/菜单/按钮/流程/字段、API 行为（错误码、参数含义、返回结构）、插件/微应用、权限/角色定义时，必须在同一次提交中同步更新 ai-kb，不要把 ai-kb 改动单独拆成一个提交
- **怎么改**：在 `_meta/feature-map.yaml` 找到对应 feature 的 chunk 清单，按 `_schema/chunk-style.md` 与 `_schema/frontmatter.md` 修改或新建 chunk，并把 frontmatter 的 `last_verified` 更新为当前主程序版本号
- **改完即止**：无需触发任何索引操作，插件容器启动时会自动对账收敛

## Playwright 测试

- Playwright 测试结果放在 `tests/playwright-results/`，包含测试环境、测试用例、结果截图等信息

## 交互规范

- **提问时附带建议**：当需要向用户提问或请求澄清时，应同时提供具体的建议选项或推荐方案，帮助用户快速决策，而非仅抛出开放式问题

## 语言偏好

- 回复一律使用简体中文，除非用户明确要求其他语言
