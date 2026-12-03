---
id: menu-navigation.ai-assistant.menu-map
title: AI 助手入口在哪
type: menu-map
feature: menu-navigation
scope: end-user
locale: zh
aliases:
  - AI 在哪
  - AI 助手怎么打开
  - 智能助手入口
  - Claude 在哪
  - 怎么找 AI
related_tools: [search_help_docs]
related_pages: []
prerequisites:
  - 应用市场已安装 ai 插件
  - 管理员已在「应用 → AI → 模型来源」启用至少一个模型
negative:
  - 未安装 ai 插件时右上「+」菜单不出现「AI 助手」一项，悬浮按钮也不渲染
  - 用户可在「应用 → AI 中心」中关闭悬浮按钮，关闭后其他入口仍可使用
  - 没有左侧栏一级菜单，AI 助手是浮窗形态
last_verified: v1.11.0
---

# AI 助手入口在哪

## 路径
- 桌面端：右上角「+」下拉 →「AI 助手」（仅安装 ai 插件后出现）
- 桌面端：屏幕右下角悬浮的圆形 AI 按钮 → 点开浮窗
- 桌面端：项目 / 任务详情里某些字段旁的 AI 小按钮（如「项目名 AI 生成」「描述 AI 生成」）
- 移动端：屏幕侧边浮动按钮（默认贴边收起，触摸唤起）
- 桌面快捷键：Cmd/Ctrl + I

悬浮按钮可在「应用 → AI 中心」中显示或隐藏，详见 [[user-settings.ai-assistant-float.howto]]。

## 权限要求
- 任何登录用户可用
- 单个会话由当前账号私有，不会跨账号

## 打开之后
- 浮窗里怎么对话（执行过程、任务列表、批量建任务、附带当前页面、反馈）：[[bot.assistant-chat.howto]]
- 手机 App 竖屏时打开的是整页「AI 助手」，用法见 [[bot.assistant-app.howto]]

## 相关
- 浮动入口、场景模式与快速开始等详细说明，随 AI 助手（ai）插件一并提供，安装后即可在 AI 助手中检索
- 模型与默认值由管理员配：[[system-setting.ai-model.howto]]
