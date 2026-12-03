/**
 * 横屏列表布局任务行的列宽与隐藏规则（表头与任务行共用），按页面宽度（容器查询 dashboard）逐级收起：
 * ≤1200 收窄、≤900 去掉子任务和项目、≤600 去掉优先级和状态（状态挪到标题前）
 * 竖屏改用 DashboardMobileRow，不走这套栅格
 */
export const ROW_LAYOUT = {
    grid: [
        'grid-cols-[16px_minmax(0,1fr)_148px_140px_100px_90px_100px] gap-6 px-3',
        '@max-[1200px]/dashboard:grid-cols-[16px_minmax(0,1fr)_76px_110px_90px_90px_90px] @max-[1200px]/dashboard:gap-3',
        '@max-[900px]/dashboard:grid-cols-[16px_minmax(0,1fr)_90px_90px_90px]',
        '@max-[600px]/dashboard:grid-cols-[16px_minmax(0,1fr)_86px]',
    ].join(' '),
    /** 子任务进度（flex） */
    mid: 'flex @max-[900px]/dashboard:hidden',
    /** 项目名（块级） */
    midText: '@max-[900px]/dashboard:hidden',
    /** 优先级、状态（flex） */
    narrow: 'flex @max-[600px]/dashboard:hidden',
    /** 标题前的状态胶囊 */
    nameStatus: 'hidden! @max-[600px]/dashboard:flex!',
} as const
