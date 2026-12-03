---
id: common-faq.ai-token-cost.faq
title: AI 用量与 token 成本
type: faq
feature: common-faq
scope: admin
locale: zh
aliases:
  - AI 收费
  - token 成本
  - AI 用了多少钱
  - AI 配额
  - AI 限流
  - 用量统计
related_tools: []
related_pages: []
prerequisites:
  - 需要系统管理员权限
negative:
  - DooTask 本身不收费——但你接入的 OpenAI / Claude / 通义等供应商按 token 计费
  - 用量页只统计次数和 token，不换算成金额
  - 只按 AI 员工设每天次数上限，不能按 token 或金额限额
last_verified: v1.11.0
---

# AI 用量与 token 成本

## 问题
管理员想知道 DooTask 接入 AI 后用了多少、谁在用、能不能给成员限额。

## 计费逻辑
- DooTask 主程序和 AI 插件本身**不向用户收费**
- 调用费用产生在所配的供应商侧（OpenAI / Anthropic / 通义 / 豆包 / 智谱 / DeepSeek 等），用 Doo AI 时扣 Doo AI 套餐额度
- 每次回复消耗的 token = 输入（系统提示 + 上下文 + 问题 + 工具结果）+ 输出
- 多轮对话越长，输入越多

## 查看用量
「应用」→「AI 中心」→「用量」（仅管理员）：
- 近 7 天 / 30 天切换
- 运行次数、token 用量、用过 AI 的成员数
- 每天运行次数走势，悬停看当天次数和 token
- 按功能排行：员工私聊、AI 助手浮窗、群聊和任务里 @、主动消息、写作辅助和 AI 搜索、应用调用、翻译、会话标题、语音转文字、其他后台功能
- 按员工、按成员排行
- 用到每天上限的人：被拒几次、几天用到上限、最近一次日期

用量保留 90 天。金额以供应商账单为准；Doo AI 的剩余额度在「模型来源」里看。

## 控制成本
1. **给员工设每天上限**：在员工设置的「每人每天上限」里填次数，再用「上限例外」给部门或成员放宽、收紧，见 [[system-setting.ai-bot.howto]]
2. **缩小谁能用**：员工的「谁能用」改成指定部门和成员
3. **选便宜的模型**：员工默认模型和后台功能用的模型选轻量模型
4. **供应商侧设硬上限**：在供应商控制台设月度预算

## 不支持
- 不能按 token 或金额给成员限额
- 没有按部门分摊账单的报表
- 应用调用（插件里的 AI 功能）只记用量，不受员工上限限制

模型来源配置：[[system-setting.ai-model.howto]]
