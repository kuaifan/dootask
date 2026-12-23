# DooTask - Open Source Team Workspace & AI Employees

English | **[中文文档](./README_CN.md)**

- [Live Demo](https://demo.dootask.com) · [Website](https://www.dootask.com/) · [Screenshots](./README_PREVIEW.md) · [Gitee Mirror](https://gitee.com/aipaw/dootask)

<a href="https://hellogithub.com/repository/kuaifan/dootask" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=b9d20a0efcb14edab8b841c7c2330eb8&claim_uid=sgtkoJVQTNdWORZ" alt="Featured｜HelloGitHub" style="width: 250px; height: 54px;" width="250" height="54" /></a>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./resources/screenshots/hero-en-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./resources/screenshots/hero-en.png">
  <img alt="DooTask Workspace Overview" src="./resources/screenshots/hero-en.png">
</picture>

DooTask is an open-source, self-hosted team workspace (AGPL-3.0) built with Laravel 13 (Swoole / PHP 8.4), Vue 3 (TypeScript / Tailwind CSS v4), and Electron. It keeps tasks, chat, docs, and AI employees in one place:

- **Projects & Tasks**: Kanban boards, Gantt timelines, custom fields, subtasks, attachments, task threads, and calendars.
- **Team Chat**: Direct messages, group chats, floating chat windows, asymmetric message encryption, and one-click message-to-task conversion.
- **Docs & Files**: Collaborative rich text (Tiptap), Markdown, mind maps, flowcharts, cloud storage, and OnlyOffice support.
- **Permission-Isolated AI Employees**: Scoped by member or department while strictly inheriting the requester's data permissions; includes personal memory, scheduled routines (morning briefs, weekly drafts, overdue follow-ups), and inline diff review for AI document edits.
- **MCP & Extensions**: Personal access tokens (`dtp_`) and MCP support for calling installed apps from the built-in App Store.

> Core features are open source and free to self-host with Docker. Enterprise support and desktop/mobile clients are available on the [official website](https://www.dootask.com/).

## One Workspace vs. Stitching 4 Tools

| Dimension | Stitching 4 Separate Tools (Kanban + Chat + Docs/Mindmap + AI/MCP Bridge) | Single DooTask Deployment |
| --- | --- | --- |
| Deployment | 4+ stacks, separate databases, reverse proxies, and upgrades | 1 Docker Compose stack (5 containers: `php`, `nginx`, `redis`, `mariadb`, `appstore`), starting from 2 vCPU / 4 GB RAM |
| Accounts & Permissions | Separate user lists, SSO wiring, and duplicated access rules | Unified accounts, departments, and project permissions |
| Context & Workflows | Copy-paste between chat threads, tasks, and documents | Messages convert to tasks in one click; docs and files attach directly to tasks |
| AI & MCP | Separate bots/plugins that often require manual permission mirroring | Permission-isolated AI employees inherit the requester's access; MCP uses personal access tokens (`dtp_`) |

## Contributing

Bug reports, feature ideas, docs improvements, and pull requests are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md) for local setup (`./cmd dev`) and PR guidelines, and check [Releases](https://github.com/kuaifan/dootask/releases) for recent version notes.

## Community

- **QQ Group**: `546574618`
- **WeChat Official Account**: `DooTask` (reply `部署` / `体验` / `文档` / `AI`)
- **WeChat Channels**: `小海豚的DooTask`

## Installation Requirements

- Required: `Docker v20.10+` and `Docker Compose v2.0+`
- Supported Systems: `CentOS/Debian/Ubuntu/macOS` and other Linux/Unix systems
- Hardware Recommendation: 2+ cores, 4GB+ memory
- Database: MariaDB (provided by the default Docker Compose `mariadb` service)
- Special Note: Windows users can install Linux environment using WSL2 before installing DooTask.

### Deploy Project

**Option 1: One-line script (recommended)**

Run it in an empty directory to clone and install automatically; run it inside an existing installation to check and upgrade:

```bash
curl -fsSL https://raw.githubusercontent.com/kuaifan/dootask/pro/bin/install | bash
```

**Option 2: Manual deployment**

```bash
# 1、Clone the project to your local machine or server

# Clone project from GitHub
git clone --depth=1 https://github.com/kuaifan/dootask.git
# Or you can use Gitee
git clone --depth=1 https://gitee.com/aipaw/dootask.git

# 2、Enter directory
cd dootask

# 3、One-click installation (Custom port installation: ./cmd install --port 80)
./cmd install
```

### Reset Password

```bash
# Reset default administrator password
./cmd repassword
```

### Change Port

```bash
# This method only changes HTTP port. For HTTPS port, please read SSL configuration below
./cmd port 80
```

### Stop Service

```bash
./cmd down
```

### Start Service

```bash
./cmd up
```

### Development & Build

Please ensure you have installed `Node.js 20.19+` (recommended `22+`)

```bash
# Development mode
./cmd dev
   
# Build project (This is for web client. For desktop apps, refer to ".github/workflows/publish.yml")
./cmd prod  
```

### SSL Configuration

#### Method 1: Automatic Configuration

```bash 
# Run command and follow the prompts
./cmd https
```

#### Method 2: Nginx Proxy Configuration

```bash 
# 1、Add Nginx proxy configuration
proxy_set_header X-Forwarded-Host $http_host;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

# 2、Run command (To cancel Nginx proxy configuration: ./cmd https close)
./cmd https agent
```

## Upgrade & Update

**Note: Please backup your data before upgrading!**

Recommended: use the one-line script (run it inside an existing installation; it pulls the latest code and finishes the upgrade in a single run):

```bash
curl -fsSL https://raw.githubusercontent.com/kuaifan/dootask/pro/bin/install | bash
```

Or use the local command:

```bash
./cmd update
```

* If you encounter 502 errors after upgrade, run `./cmd reup` to restart services.

## Project Migration

After installing the new project, follow these steps to complete migration:

1、Backup the MariaDB database

```bash
# Run command in the old project
./cmd mysql backup
```

> `./cmd mysql` is the CLI subcommand name; backups run against the MariaDB container.

2、Copy the following files and directories from old project to the same paths in new project

 - `Database backup file`
 - `docker/appstore`
 - `public/uploads`

3、Restore database to new project
```bash
# Run command in the new project
./cmd mysql recovery
```

## Uninstall Project

```bash
./cmd uninstall
```

### More Commands

```bash
./cmd help
```
