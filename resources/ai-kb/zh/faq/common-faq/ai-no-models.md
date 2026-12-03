---
id: common-faq.ai-no-models.faq
title: AI 助手没有可用模型
type: faq
feature: common-faq
scope: end-user
locale: zh
aliases:
  - 没有模型
  - 模型为空
  - AI 用不了
  - 找不到 AI
  - AI 不响应
  - 模型下拉空
related_tools: []
related_pages: [ai_assistant_panel]
prerequisites: []
negative:
  - DooTask 主程序不内置任何 AI 模型，必须安装 AI 中心应用并启用模型来源
  - 普通成员不能配置模型来源，只能请管理员处理
last_verified: v1.11.0
---

# AI 助手没有可用模型

## 问题
- 浮窗里模型列表为空
- 找 AI 员工时回复「没有可用的模型，请联系管理员」
- 联系人和 @ 候选里看不到 AI 员工

## 原因
1. 没有安装 AI 中心应用
2. 没有启用任何模型来源：既没开通 Doo AI，也没填其他服务商的 API Key
3. 员工「可以切换」的范围里没有一个已启用的模型：这种员工不会出现在联系人和 @ 里
4. 你不在这个员工的「谁能用」里，或者员工被停用
5. 模型已启用但上游不可用：Key 过期、额度或余额用完

## 解决
1. 管理员安装 AI 中心应用（[[appstore.install.howto]]）
2. 管理员在「应用 → AI → 模型来源」启用 Doo AI 或填写 API Key（[[system-setting.ai-model.howto]]）
3. 管理员在「应用 → AI → 员工」检查这个员工的模型范围、谁能用和启用状态（[[system-setting.ai-bot.howto]]）
4. 上游报错时，管理员检查额度、余额和 Key

## 不支持
- 普通成员不能自己填 API Key
- 主程序不能跳过 AI 中心应用直接连模型
