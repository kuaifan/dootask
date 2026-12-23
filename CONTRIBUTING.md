# Contributing to DooTask

English | [中文说明](#参与贡献)

Thanks for your interest in contributing to DooTask. Whether you are reporting a bug, proposing a feature, improving docs, or submitting code, please follow the notes below.

## Reporting Issues

- Search [existing issues](https://github.com/kuaifan/dootask/issues) before opening a new one to avoid duplicates.
- For bugs, include:
  - DooTask version (`v1.x.x`) and deployment mode (Docker / source / desktop / mobile)
  - Steps to reproduce, expected behavior, and actual behavior
  - Relevant logs or screenshots (strip tokens, passwords, and private data)
- For feature requests, describe the concrete workflow or problem you are trying to solve.

## Local Development

Prerequisites:

- `Docker v20.10+` and `Docker Compose v2.0+`
- `Node.js 20.19+` (recommended `22+`)

```bash
git clone https://github.com/kuaifan/dootask.git
cd dootask
./cmd dev
```

Common commands:

- `./cmd dev` — start the development environment
- `./cmd prod` — build web frontend assets
- `./cmd help` — list available CLI helpers

## Pull Request Guidelines

1. Fork the repository and create a branch from `pro` (the default branch).
2. Keep changes focused and scoped to a single issue or improvement.
3. Follow existing project conventions (ESLint / TypeScript / PHPStan / PHPUnit where applicable).
4. Test your change locally and describe what changed and how you verified it in the PR body.
5. By submitting a pull request, you agree that your contribution will be licensed under the repository's [AGPL-3.0](./LICENSE) license.

## Security Reports

If you find a security vulnerability, please avoid posting exploit details in a public issue. Open a minimal issue asking to coordinate privately or use GitHub Security Advisories if enabled.

## Code of Conduct

Be constructive, direct, and respectful. Focus discussion on the technical problem, code, and user experience.

---

# 参与贡献

感谢你关注并参与 DooTask 开源建设。无论是反馈 Bug、提交需求、完善文档还是贡献代码，都可以参考以下说明。

## 提交 Issue

- 新建前请先搜索[已有 Issue](https://github.com/kuaifan/dootask/issues)，避免重复提交。
- 反馈 Bug 时建议附上：
  - DooTask 版本号（`v1.x.x`）与运行方式（Docker / 源码 / 桌面端 / 移动端）
  - 复现步骤、预期结果与实际表现
  - 相关日志或截图（请先脱敏令牌、密码等敏感信息）
- 提交功能建议时，请说明具体使用场景和要解决的问题。

## 本地开发

环境要求：

- `Docker v20.10+` 与 `Docker Compose v2.0+`
- `Node.js 20.19+`（推荐 `22+`）

```bash
git clone https://github.com/kuaifan/dootask.git
cd dootask
./cmd dev
```

常用命令：

- `./cmd dev` — 启动开发模式
- `./cmd prod` — 构建网页端前端产物
- `./cmd help` — 查看全部可用命令

## Pull Request 规范

1. Fork 本仓库，并基于默认分支 `pro` 创建新分支。
2. 保持改动聚焦，每个 PR 尽量只解决一个问题或一项改进。
3. 遵循仓库现有代码风格与检查规范（ESLint / TypeScript / PHPStan / PHPUnit 等）。
4. 提交前在本地完成验证，并在 PR 描述中简明说明改动内容与验证方式。
5. 提交 PR 即表示你同意你的贡献按本仓库的 [AGPL-3.0](./LICENSE) 协议发布。

## 安全问题

若发现安全漏洞，请不要在公开 Issue 中直接贴出利用细节，可先开一条不含细节的 Issue 联系维护者私下沟通。

## 行为准则

保持理性、直接、互相尊重，讨论聚焦于技术问题、代码本身与使用体验。
