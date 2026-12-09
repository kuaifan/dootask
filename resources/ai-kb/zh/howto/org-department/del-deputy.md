---
id: org-department.del-deputy.howto
title: 罢免部门管理员
type: howto
feature: org-department
scope: admin
locale: zh
aliases:
  - 罢免部门管理员
  - 取消部门管理员
  - 移除 deputy
  - 删除部门管理员
  - 撤销部门管理员
  - 部门管理员怎么去掉
related_tools: []
related_pages: []
prerequisites:
  - 需要系统管理员权限（userIsAdmin）
  - 目标部门已存在
negative:
  - 默认罢免（`keep_member=1`）仅删除 `user_department_owners` 记录并将部门群内 role 降为 0，原管理员保留在部门与部门群中；传 `keep_member=0` 时才会同时从 `user_department_members` 移除并退出部门群
  - 不能罢免部门负责人（owner_userid）；接口对 owner_userid 调用时仅做悬挂记录清理，不会把负责人踢出部门或群
  - 操作幂等：重复罢免非 deputy 用户不报错也不做任何事
  - 仅系统管理员可调用
last_verified: v1.11.0
---

# 罢免部门管理员

## 入口
- 桌面端：管理后台 → 团队管理 → 选中部门 → 在成员列表中找到该部门管理员 → 操作菜单「取消部门管理员」
- 接口：`POST api/users/department/deldeputy`，参数 `id`（部门 id）+ `userid`（被罢免用户）+ `keep_member`（可选，默认 `1` 保留为普通成员、`0` 移出部门与群）

## 操作步骤
1. 选择目标部门
2. 选择要罢免的部门管理员（必须当前是该部门的 deputy）
3. 提交，成功提示「罢免成功」

## 罢免后系统的副作用
| 副作用 | 说明 |
|---|---|
| 删除 deputy 记录 | `user_department_owners` 表对应行删除 |
| 群内身份与去留 | `keep_member=1`（默认）：保留在部门与部门群，群内 role 降为 0；`keep_member=0`：从 `user_department_members` 移除并退出部门群 |
| 推送 groupUpdate | 部门群内其他成员实时收到 deputy_ids 变更 |

## 误操作恢复
没有"撤销罢免"，重新走 [[org-department.add-deputy.howto]] 即可（流程一致，自动恢复部门管理员身份与群管理员权限）。

## 不支持
- 不能罢免部门负责人（owner_userid）；改负责人要用 [[org-department.add.howto]] 传 id + 新 owner_userid
- 不能批量罢免，逐个用户调接口

## 相关
- 任命：[[org-department.add-deputy.howto]]
- 部门负责人/管理员的角色定义：[[org-department.deputy.concept]]
