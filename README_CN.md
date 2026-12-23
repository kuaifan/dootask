# DooTask - 开源团队协作与 AI 员工工作台

**[English](./README.md)** | 中文文档

- [在线演示](https://demo.dootask.com) · [官方网站](https://www.dootask.com/) · [截图预览](./README_PREVIEW.md) · [Gitee 镜像](https://gitee.com/aipaw/dootask)

<a href="https://hellogithub.com/repository/kuaifan/dootask" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=b9d20a0efcb14edab8b841c7c2330eb8&claim_uid=sgtkoJVQTNdWORZ" alt="Featured｜HelloGitHub" style="width: 250px; height: 54px;" width="250" height="54" /></a>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./resources/screenshots/hero-cn-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./resources/screenshots/hero-cn.png">
  <img alt="DooTask 产品全景预览" src="./resources/screenshots/hero-cn.png">
</picture>

DooTask 是一套可以自己用 Docker 部署的开源团队协作工具（AGPL-3.0），基于 Laravel 13（Swoole / PHP 8.4）+ Vue 3（TypeScript / Tailwind CSS v4）+ Electron 开发，把项目任务、聊天、文档和 AI 员工放在同一个工作台里：

- **项目与任务**：看板、甘特图、自定义字段、子任务、附件、任务讨论流、团队日历。
- **团队聊天**：单聊、群聊、浮窗会话，支持消息非对称加密，群聊消息可直接转成任务。
- **文档与云盘**：在线富文本（Tiptap）、Markdown、思维导图、流程图、云盘文件，支持接入 OnlyOffice。
- **AI 员工（权限隔离）**：可按成员/部门配置使用范围，数据权限严格跟随发起人；支持个人习惯记忆、晨报/周报/逾期跟进等定时任务，以及文档内直接改稿与红绿对比审阅。
- **MCP 与扩展**：支持个人访问令牌（`dtp_`）与 MCP 调用已安装的应用能力，内置应用商店。

> 核心代码开源免费，支持 Docker 一键私有化部署；如需企业商业支持或桌面/移动端下载，可访问[官方网站](https://www.dootask.com/)。

## 一套工作台 vs 拼装 4 套工具

| 对比项 | 拼装 4 套工具（看板 + 团队聊天 + 文档/脑图 + AI/MCP 桥接） | 单独部署一个 DooTask |
| --- | --- | --- |
| 部署与维护 | 多套服务、多个数据库与反代配置，升级排查链路长 | 一份 Docker Compose（5 个容器：`php`、`nginx`、`redis`、`mariadb`、`appstore`），2 核 4G 起步 |
| 账号与权限 | 需要分别维护成员账号、SSO 或多套权限规则 | 统一账号、部门与项目权限模型 |
| 协作衔接 | 聊天、任务、文档分散，跨工具搬运上下文成本高 | 聊天消息一键转任务，文档与文件直接挂载在任务中 |
| AI 与 MCP | 需额外桥接插件并手动对齐数据可见范围 | 权限隔离 AI 员工严格继承发起人数据权限；MCP 复用个人访问令牌（`dtp_`） |

## 参与贡献

欢迎提交 Issue、改进文档或发起 PR。本地启动（`./cmd dev`）与 PR 规范请查看 [CONTRIBUTING.md](./CONTRIBUTING.md)，近期版本改动见 [Releases](https://github.com/kuaifan/dootask/releases)。

## 交流反馈

- **QQ 交流群**：`546574618`
- **微信服务号**：`DooTask`（回复 `部署` / `体验` / `文档` / `AI` 查看常用指引）
- **微信视频号**：`小海豚的DooTask`

## 安装程序

- 必须安装：`Docker v20.10+` 和 `Docker Compose v2.0+`
- 支持环境：`Centos/Debian/Ubuntu/macOS` 等 linux/unix 系统
- 硬件建议：2核4G以上
- 数据库：MariaDB（默认 Docker Compose 中的 `mariadb` 服务）
- 特别说明：Windows 可以使用 WSL2 安装 Linux 环境后再安装 DooTask。

### 部署项目

**方式一：一键脚本（推荐）**

在空目录中执行即自动克隆并安装；在已安装目录中执行则自动检查并升级：

```bash
curl -fsSL https://raw.githubusercontent.com/kuaifan/dootask/pro/bin/install | bash
```

**方式二：手动部署**

```bash
# 1、克隆项目到您的本地或服务器

# 通过github克隆项目
git clone --depth=1 https://github.com/kuaifan/dootask.git
# 或者你也可以使用gitee
git clone --depth=1 https://gitee.com/aipaw/dootask.git

# 2、进入目录
cd dootask

# 3、一键安装项目（自定义端口安装，如：./cmd install --port 80）
./cmd install
```

### 重置密码

```bash
# 重置默认管理员密码
./cmd repassword
```

### 更换端口

```bash
# 此方法仅更换http端口，更换https端口请阅读下面SSL配置
./cmd port 80
```

### 停止服务

```bash
./cmd down
```

### 启动服务

```bash
./cmd up
```

### 开发编译

请确保你已经安装了 `Node.js 20.19+`（推荐 `22+`）

```bash
# 开发模式
./cmd dev
   
# 编译项目（这是网页端的，客户端请参考“.github/workflows/publish.yml”文件）
./cmd prod  
```

### SSL 配置

#### 方法1：自动配置

```bash 
# 执行指令，根据提示执行即可
./cmd https
```

#### 方法2：Nginx 代理配置

```bash 
# 1、Nginx 代理配置添加
proxy_set_header X-Forwarded-Host $http_host;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

# 2、执行指令（如果取消 Nginx 代理配置请运行：./cmd https close）
./cmd https agent
```

## 升级更新

**注意：在升级之前请备份好你的数据！**

推荐使用一键脚本升级（在已安装目录中执行，自动拉取最新代码并完成升级，无需重复执行）：

```bash
curl -fsSL https://raw.githubusercontent.com/kuaifan/dootask/pro/bin/install | bash
```

或使用本地命令：

```bash
./cmd update
```

* 如果升级后出现502请运行 `./cmd reup` 重启服务即可。

## 迁移项目

在新项目安装好之后按照以下步骤完成项目迁移：

1、备份 MariaDB 数据库

```bash
# 在旧的项目下执行指令
./cmd mysql backup
```

> `./cmd mysql` 为 CLI 子命令名称，实际操作的是 MariaDB 容器。

2、将旧项目以下文件和目录拷贝至新项目同路径位置

 - `数据库备份文件`
 - `docker/appstore`
 - `public/uploads`

3、还原数据库至新项目
```bash
# 在新的项目下执行指令
./cmd mysql recovery
```

## 卸载项目

```bash
./cmd uninstall
```

### 更多指令

```bash
./cmd help
```
