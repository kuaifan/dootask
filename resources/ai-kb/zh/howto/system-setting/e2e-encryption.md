---
id: system-setting.e2e-encryption.howto
title: 传输加密设置
type: howto
feature: system-setting
scope: admin
locale: zh
aliases:
  - 传输加密怎么开
  - 关闭传输加密
  - 端到端加密怎么开
  - E2EE 怎么设
  - 消息加密在哪开
  - 怎么开 e2e
  - 聊天加密怎么打开
  - 关闭端到端加密
related_tools: []
related_pages: []
prerequisites:
  - 需要系统管理员权限
  - 部署环境变量 SYSTEM_SETTING 不为 disabled
negative:
  - 传输加密只作用于网络传输过程，不会对已落库的历史消息追溯加密
  - 关键词搜索不能搜到传输中的密文内容，已落库的明文消息仍可搜索
  - 不区分私聊 / 群聊：是否加密由全局开关统一控制，而非会话类型
  - 撤回 / 编辑消息的时长限制由 msg_rev_limit / msg_edit_limit 决定，与传输加密无关
last_verified: v1.11.0
---

# 传输加密设置

## 入口
桌面端：左上角头像 →「系统设置」→「帐号与安全」→「传输加密」。

字段名：`e2e_message`，开关枚举 `open` / `close`，默认 `close`。

## 开启后影响哪些通道
开启后，客户端与服务端通过 `POST api/e2e/handshake` 进行 X25519 密钥交换，派生双向对称会话密钥，后续传输统一使用 `XChaCha20-Poly1305` 对称加密（兼容 HTTP 与 HTTPS 部署环境）：

- **HTTP 接口**：除握手接口（`e2e/handshake`）与文件上传/下载等二进制流式接口外，**全部 JSON 接口的请求体与响应体**都会自动加密传输，请求头仅携带 32 位会话标识 `X-E2E-Sid`。
- **WebSocket 通道**：建连后通过 `encrypt` 指令绑定当前会话 ID，服务端推送消息统一走对称加密；管理员切换开关时已连接客户端会实时同步状态。
- **自动恢复**：若服务端缓存重启或会话过期（返回 `ret: -4099`），客户端会自动重新握手并无感重发原请求。

## 操作步骤
1. 进入「系统设置」→「帐号与安全」
2. 「传输加密」选「开启」或「关闭」
3. 页面底部「提交」保存，立即生效（无需重启）

## 不支持
- 不能按用户 / 会话粒度单独开关，只能全局开 / 关
- 仅加密客户端与服务端之间的传输链路，并非服务端零知识存储加密
- 调试环境（`window.systemInfo.debug === "yes"`）下不执行加密，方便抓包调试
