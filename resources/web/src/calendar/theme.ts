/**
 * 日历主题：颜色全部用 CSS 变量，随浅色 / 深色切换，不用重设主题；格子不另铺底色（周末、时间列同页面底色）
 * 库里写死、主题配置管不到的颜色在 calendar.css
 */
import type {Options} from 'tui-calendar-hi'

const line = '1px solid var(--color-separator)'

export const calendarTheme: NonNullable<Options['theme']> = {
    common: {
        border: line,
        backgroundColor: 'transparent',
        holiday: {color: 'var(--color-danger)'},
        saturday: {color: 'var(--color-primary)'},
        dayName: {color: 'var(--color-text-2)'},
        today: {color: 'var(--color-on-accent)'},
        gridSelection: {
            backgroundColor: 'color-mix(in srgb, var(--color-primary) 10%, transparent)',
            border: '1px solid var(--color-primary)',
        },
    },
    month: {
        dayName: {
            borderLeft: 'none',
            backgroundColor: 'inherit',
        },
        holidayExceptThisMonth: {color: 'color-mix(in srgb, var(--color-danger) 45%, transparent)'},
        dayExceptThisMonth: {color: 'var(--color-text-4)'},
        weekend: {backgroundColor: 'inherit'},
        moreView: {
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface-overlay)',
        },
        // 库只读标题栏的 backgroundColor，高度、内边距写死在库里，间距在 calendar.css 覆盖
        moreViewTitle: {backgroundColor: 'var(--color-fill)'},
    },
    week: {
        dayName: {
            borderTop: 'none',
            borderBottom: 'none',
            borderLeft: line,
            backgroundColor: 'inherit',
        },
        today: {
            color: 'var(--color-text)',
            backgroundColor: 'inherit',
        },
        pastDay: {color: 'var(--color-text-4)'},
        panelResizer: {border: line},
        dayGrid: {borderRight: line},
        dayGridLeft: {
            width: '100px',
            backgroundColor: '',
            borderRight: line,
        },
        weekend: {backgroundColor: 'inherit'},
        timeGridLeft: {
            width: '100px',
            backgroundColor: 'inherit',
            borderRight: line,
        },
        timeGridLeftAdditionalTimezone: {backgroundColor: 'inherit'},
        timeGridHourLine: {borderBottom: line},
        timeGridHalfHourLine: {borderBottom: '1px dotted var(--color-separator)'},
        timeGrid: {borderRight: line},
        nowIndicatorLabel: {color: 'var(--color-primary)'},
        nowIndicatorPast: {border: '1px solid color-mix(in srgb, var(--color-primary) 30%, transparent)'},
        nowIndicatorBullet: {backgroundColor: 'var(--color-primary)'},
        nowIndicatorToday: {border: '1px solid var(--color-primary)'},
        nowIndicatorFuture: {border: '1px solid var(--color-primary)'},
        pastTime: {color: 'var(--color-text-4)'},
        futureTime: {color: 'var(--color-text-2)'},
        gridSelection: {color: 'var(--color-primary)'},
    },
}
