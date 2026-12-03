---
id: user-settings.language.howto
title: 切换界面语言
type: howto
feature: user-settings
scope: end-user
locale: zh
aliases:
  - 改语言
  - 换语言
  - 切换中文
  - 切换英文
  - 改成繁体
  - 怎么变英文
  - language switch
related_tools: []
related_pages: [setting]
prerequisites: []
negative:
  - 语言切换只影响当前设备的当前浏览器 / 客户端，不会改其他成员，也不会同步到你登录的其他设备
  - 不影响其他用户给你发的消息（消息不会自动翻译，要单独用「消息翻译」功能）
  - 某些插件 / 微应用可能未提供完整翻译，会回退到中文 / 英文
last_verified: v1.10.38
---

# 切换界面语言

## 入口

- 电脑端：左上角头像 →「个人设置」→ 左侧菜单「语言设置」
- 手机端：「应用」→「设置」→「语言设置」
- 登录页也可以直接切换语言

## 支持的语言

简体中文（zh）、繁體中文（zh-CHT）、English（en）、한국어（ko）、日本語（ja）、Deutsch（de）、Français（fr）、Indonesia（id）、Русский язык（ru）。列表由前端 `resources/web/src/i18n/language.ts` 的 `languageList` 决定，「语言设置」页平铺的就是全部。

## 操作步骤

1. 进入「语言设置」
2. 页面平铺全部语言：每项是国旗 + 该语言自己的写法（如 English、日本語），下面小字是当前界面语言里的译名（如「英语」），切错了也能认出来；繁體中文同样用中国国旗。电脑端是三列卡片，手机竖屏是带对勾的列表
3. 点选目标语言后点底部「提交」，弹出「切换语言需要刷新后生效，是否确定刷新？」，确定后页面刷新，换成新语言
4. 选择保存在当前浏览器 / 客户端本地（`__system:languageName__`），其他设备要各自切换；首次打开时按系统语言自动选择

## 影响范围

- 界面上的所有文字
- 服务端会记下你最近使用的语言（`users.lang`），邮件通知、AI 助手回复等按它选择语言

## 不影响

- 已发出的聊天消息（消息内容不会自动翻译）
- 其他用户看到你的昵称 / 资料
- 文件名 / 任务名 / 评论原文
