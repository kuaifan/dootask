---
id: menu-navigation.ai-config.menu-map
title: AI 员工和模型配置入口在哪
type: menu-map
feature: menu-navigation
scope: admin
locale: zh
aliases:
  - AI 配置在哪
  - 怎么配置 AI 模型
  - AI 设置入口
  - AI 员工在哪管理
  - 模型来源在哪
  - 加 Claude 的 key 在哪
related_tools: []
related_pages: []
prerequisites:
  - 已安装 AI 中心应用
  - 需要系统管理员权限
negative:
  - AI 配置不在「系统设置」菜单里，都在 AI 中心应用内
  - 普通成员打开 AI 中心应用看到的是首页，没有管理页签和新建入口
last_verified: v1.11.0
---

# AI 员工和模型配置入口在哪

## 路径
- 桌面端：左侧栏「应用」→「AI 中心」
- 移动端：底部「应用」→「AI 中心」

## 管理员的四个页签
- **员工**：新建、修改、停用 AI 员工，设技能、模型、谁能用
- **模型来源**：Doo AI 套餐与额度、各服务商的 API Key 和模型列表
- **用量**：近 7 天 / 30 天的运行次数、token 用量、每天走势，按功能、员工、成员的排行，以及用到每天上限的人
- **设置**：外部工具（MCP）、后台功能（翻译、会话标题、语音转文字）用的模型、主动消息等全局配置；最下面「我的」是只对自己生效的悬浮按钮、我的主动消息、关注与记忆

点员工卡片、模型来源会进入详情页，左上角箭头返回；MCP、限额规则、自定义主动消息这类小表单在右侧抽屉里编辑。

## 普通成员看到什么
AI 助手入口、悬浮按钮开关、「试试这样问」和自己能用的 AI 员工列表；员工设了每天上限时，会显示今天还能用几次。不在 AI 助手服务范围内的成员看不到浮窗、AI 搜索等入口。没有管理页签，也没有新建入口。

## 不支持
- 「系统设置」里没有 AI 配置
- 普通成员不能查看 API Key 和团队用量

## 相关
- 配置模型来源：[[system-setting.ai-model.howto]]
- 管理 AI 员工：[[system-setting.ai-bot.howto]]
