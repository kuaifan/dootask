/**
 * 窄屏标题栏的统一规格（以会话页为准）：高 52px，返回键、右侧图标按钮各占 52px 宽、贴边
 * - 返回键见 NavBack，右侧图标按钮见 NavIcon；自带触发元素的菜单（如任务菜单）直接套 NAV_ICON_CLASS
 */

/** 右侧图标按钮：52px 宽、撑满标题栏高度，图标 22px 灰色 */
export const NAV_ICON_CLASS = 'flex h-full w-[52px] shrink-0 cursor-pointer items-center justify-center text-[22px] text-text-2'
