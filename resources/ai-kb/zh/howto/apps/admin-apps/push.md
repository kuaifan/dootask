---
id: app-admin.push.howto
title: APP 推送入口
type: howto
feature: app-admin
scope: admin
locale: zh
aliases:
  - APP 推送怎么打开
  - 手机推送配置
  - 推送服务设置
  - DooPush 设置
  - DooPush 推送
related_tools: []
related_pages: [application]
prerequisites:
  - 需要系统管理员权限
  - 已取得对应推送服务的应用凭证
negative:
  - APP 推送不作用于 Web 端和桌面端
  - 配置页没有测试推送和事件订阅按钮
last_verified: v1.12.0
---

# APP 推送入口

## 是什么
APP 推送应用让管理员配置 DooTask 移动端通知：统一使用 DooPush，可选系统配置（默认）、自定义或关闭。任务和审批等提醒通过会话消息进入推送链路。

## 入口
- 桌面端：左侧「应用」→「管理员」分区 →「APP 推送」卡片，打开配置抽屉。
- 也可从左上角头像 →「系统设置」→ 左侧「APP 推送」进入相同表单。

## 配置项
- 「推送服务」：系统配置（默认，使用官方推送服务，无需配置）/ 自定义 / 关闭。
- 「推送内容」（推送未关闭时显示）：完整内容（默认）/ 隐私模式（不向第三方传递聊天明文）/ 自定义格式（自定义标题与内容模板，支持可选群聊单独设置及效果预览）。
- 选择「自定义」时填写 App ID、密码形式输入的 App Secret、服务地址，需搭配自行打包的 App。
- 服务地址留空使用 https://doopush.com/api/v1。
- 点击底部「提交」保存；详细字段及设备绑定见 [[push-notice.config.howto]]。

## 不支持
- APP 推送不作用于 Web 端和桌面端。
- 配置页没有测试推送和事件订阅按钮。
- 推送送达依赖推送服务可达和手机通知权限，不能保证所有设备即时送达。
