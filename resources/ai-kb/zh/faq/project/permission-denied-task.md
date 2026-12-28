---
id: project.permission-denied-task.faq
title: 为什么看不到或不能改任务（项目与私密任务权限）
type: faq
feature: project
scope: end-user
locale: zh
aliases:
  - 改不了任务
  - 任务权限不足
  - 没有权限改任务
  - 看不到私密任务
  - 任务字段灰色
  - 不能拖任务
related_tools: [get_project]
related_pages: [task_detail, project_settings]
prerequisites: []
negative:
  - 私密任务（仅任务成员可见 / 仅指定成员可见）对无权成员在详情、正文、历史、附件、日志、搜索中均不可访问
  - 子任务继承父任务可见性，不能单独放开或收窄权限
  - 项目拥有者 / 管理员不会被项目权限规则拦截，只可能被任务删除 / 归档状态拦
  - 站点管理员（userIsAdmin）不会自动绕过项目权限
  - 任务可见但改不动，通常是 ProjectPermission 配置问题，不是 BUG
last_verified: v1.13.0
---

# 为什么看不到或不能改任务（项目与私密任务权限）

## 问题
搜不到或打不开某个任务（提示无权限），或打开任务详情页能看到任务但字段全是灰色不可编辑、拖动卡片报「无权限」。

## 原因
DooTask 检查 5 层权限：
1. **私密任务可见性**（[[task.field.visibility.concept]]）：任务设为「仅任务成员可见」（visibility=2）或「仅指定成员可见」（visibility=3）时，仅**任务创建人、项目负责人/管理员、任务成员（负责人/协作者）与指定可见成员**可访问；无权成员在详情、正文、历史、附件、日志、搜索中均不可访问，且**子任务继承父任务可见性**
2. **项目角色**（[[project.role.concept]]）：你是普通成员 / 管理员 / 拥有者哪一档
3. **项目权限规则**（[[project.permission.concept]] ProjectPermission）：你所在主体对对应权限点是否勾选
4. **任务身份**（task_leader / task_assist）：你是否任务负责人 / 协作者
5. **任务状态**：deleted_at / archived_at / complete_at 可能让某些操作不可逆

看不到或报无权限通常卡在第 1 层；可见但改不动通常卡在第 3 层。

## 自查步骤
1. 若搜不到/打不开任务：确认该任务（或其父任务）是否设为私密任务，你是否在任务成员或指定可见成员名单中
2. 若能看到但改不动：看项目顶栏自己的角色（拥有者「★」、管理员「⚙」、普通成员无标），请拥有者 / 管理员核对「项目权限规则」（如改截止时间对应 `TASK_TIME`）
3. 若你是任务负责人 / 协作者，但 task_leader / task_assist 主体对应权限点被关闭，也会操作失败

## 解决
- 看不到私密任务：请任务创建人、任务成员或项目负责人/管理员将你加入任务成员或指定可见成员列表
- 可见但改不动：请拥有者 / 管理员到项目设置 → 权限规则勾选对应权限点，或将你设为任务负责人（[[task.field.owner-assist.concept]]）

## 不支持
- 无权成员无法通过接口或搜索绕过查看私密任务的详情、正文、历史、附件与日志
- 没有"申请权限"按钮，必须人工沟通
- 普通成员不能查看 ProjectPermission 详细矩阵，只看得到结果
