---
id: user-account.login.howto
title: 登录账号
type: howto
feature: user-account
scope: end-user
locale: zh
aliases:
  - 怎么登录
  - 登录 DooTask
  - 登录方式
  - 怎么进系统
  - 登不上
  - 密码登录
  - 升级后重新登录
related_tools: []
related_pages: []
prerequisites: []
negative:
  - 邮箱、密码各自最长 32 字符，超过提示「帐号或密码错误」
  - 账号被停用（disable_at 非空）会提示「帐号已停用」，需联系管理员
  - 开启「注册需邮箱验证」时，未验证邮箱的账号无法登录，必须先完成验证（[[user-account.email-verify.howto]]）
  - 多次失败后系统会强制要求填验证码（[[user-account.login-codeimg.howto]]）
  - 扫码登录二维码一次性生效，被消费后立即失效不可复用
  - 设备下线或退出登录后，旧会话凭证无法新建或重连 WebSocket 实时通道
  - 升级新版 Token 机制后旧会话与旧机器人凭证失效，需重新登录并重新获取机器人 `/token`
last_verified: v1.13.0
---

# 登录账号

## 入口
- 登录页：`/login`
- 客户端启动时自动跳转
- Web、桌面端和移动端登录页会显示管理员配置的登录 Logo 和系统别名；未配置时显示内置 DooTask 品牌

## 支持的登录方式
DooTask 同时支持以下登录方式（在登录页可切换）：

1. **邮箱 + 密码**：默认方式
2. **扫码登录**：已登录端扫码登录另一端，二维码一次性生效，详见 [[user-account.login-qrcode.howto]]
3. **LDAP**：管理员启用 LDAP 时，邮箱+LDAP 密码也可登录，系统自动同步用户
4. **SSO**：管理员配置 OAuth/SAML 后，登录页会出现对应按钮（具体取决于插件）

## 邮箱密码登录步骤
1. 填邮箱、密码
2. 若系统判定需要验证码（API `login/needcode` 返回 need），填图形验证码
3. 提交，成功返回 token 和用户信息

## 登录后行为与会话安全
- 写入 `last_ip`、`last_at`、`line_ip`、`line_at`，生成登录 token（默认 30 天有效，可在系统设置 `token_valid_days` 调整）
- 首次登录会自动创建「📝 个人项目」
- **扫码一次性生效**：扫码登录二维码仅一次有效，扫码确认并被消费后立即作废，无法被重复使用
- **实时通道吊销重连保护**：在设备管理中将某设备踢下线（[[user-account.device.howto]]）或主动退出登录（[[user-account.logout.howto]]）后，对应设备的 HTTP 凭证立即失效，且无法再使用旧凭证新建或重连 WebSocket 实时通道
- **升级新版 Token 机制**：升级至新版 Token 机制后，所有旧登录会话将失效，用户需重新登录；自建机器人也需在「机器人管理」单聊中重新执行 `/token` 获取新凭证

## 常见错误
- **帐号或密码错误**：邮箱不存在或密码不对；连续错误后会触发验证码
- **请输入验证码 / 请输入正确的验证码**：触发风控，需填图形验证码
- **您还没有验证邮箱**：需先按 [[user-account.email-verify.howto]] 完成验证
- **帐号已停用**：账号被管理员禁用，联系管理员恢复

## 不支持
- 不支持复用已消费的扫码登录二维码
- 设备下线或退出后不支持使用旧凭证新建或重连 WebSocket 会话
- 旧版 Token 在升级新版 Token 机制后无法继续使用
