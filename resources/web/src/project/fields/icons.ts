/**
 * 任务自定义字段预设图标与按类型默认图标解析
 * - 与后端 ProjectFieldValidator::ALLOWED_ICONS 及 App 端 customFieldIcons.ts 保持一致
 */
import type {Component} from 'vue'
import {
    AlignLeft,
    BadgeDollarSign,
    BarChart3,
    Bookmark,
    Briefcase,
    Bug,
    Building2,
    Calendar,
    CalendarClock,
    CircleDot,
    Clock,
    Code2,
    FileText,
    Flag,
    Flame,
    Gauge,
    Globe,
    Hash,
    Layers,
    Link2,
    ListChecks,
    Mail,
    MapPin,
    Milestone,
    Paperclip,
    Percent,
    Phone,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    SquareCheck,
    Star,
    Tag,
    Type,
    UserRound,
    Users,
} from 'lucide-vue-next'
import type {FieldConfig, FieldType, ProjectField} from './types'

export interface FieldIconPreset {
    key: string
    icon: Component
}

/** 36 个精选预设图标（6×6 宫格），顺序与后端 ALLOWED_ICONS 保持一致 */
export const FIELD_ICON_PRESETS: ReadonlyArray<FieldIconPreset> = [
    // 各字段类型语义默认图标
    {key: 'type', icon: Type},
    {key: 'align-left', icon: AlignLeft},
    {key: 'hash', icon: Hash},
    {key: 'circle-dot', icon: CircleDot},
    {key: 'list-checks', icon: ListChecks},
    {key: 'calendar', icon: Calendar},
    {key: 'calendar-clock', icon: CalendarClock},
    {key: 'user-round', icon: UserRound},
    {key: 'square-check', icon: SquareCheck},
    {key: 'link-2', icon: Link2},
    // 常用业务扩展图标
    {key: 'sliders-horizontal', icon: SlidersHorizontal},
    {key: 'file-text', icon: FileText},
    {key: 'tag', icon: Tag},
    {key: 'bookmark', icon: Bookmark},
    {key: 'flag', icon: Flag},
    {key: 'star', icon: Star},
    {key: 'sparkles', icon: Sparkles},
    {key: 'flame', icon: Flame},
    {key: 'badge-dollar-sign', icon: BadgeDollarSign},
    {key: 'percent', icon: Percent},
    {key: 'gauge', icon: Gauge},
    {key: 'bar-chart-3', icon: BarChart3},
    {key: 'clock', icon: Clock},
    {key: 'milestone', icon: Milestone},
    {key: 'layers', icon: Layers},
    {key: 'shield-check', icon: ShieldCheck},
    {key: 'bug', icon: Bug},
    {key: 'code-2', icon: Code2},
    {key: 'users', icon: Users},
    {key: 'building-2', icon: Building2},
    {key: 'briefcase', icon: Briefcase},
    {key: 'phone', icon: Phone},
    {key: 'mail', icon: Mail},
    {key: 'map-pin', icon: MapPin},
    {key: 'globe', icon: Globe},
    {key: 'paperclip', icon: Paperclip},
]

const ICON_MAP: ReadonlyMap<string, Component> = new Map(
    FIELD_ICON_PRESETS.map(item => [item.key, item.icon]),
)

/** 按字段类型返回默认图标 key（日期含时间时自动切换为 CalendarClock） */
export function defaultFieldIconKey(type: FieldType, config?: FieldConfig | null): string {
    switch (type) {
        case 'text': return 'type'
        case 'textarea': return 'align-left'
        case 'number': return 'hash'
        case 'select': return 'circle-dot'
        case 'multi_select': return 'list-checks'
        case 'date': return config?.include_time ? 'calendar-clock' : 'calendar'
        case 'user': return 'user-round'
        case 'checkbox': return 'square-check'
        case 'url': return 'link-2'
    }
}

/** 解析字段当前生效的图标 key（优先 config.icon，未设置或不合法时回退到类型默认） */
export function resolveFieldIconKey(field: Pick<ProjectField, 'type' | 'config'>): string {
    const custom = field.config?.icon?.trim()
    if (custom && ICON_MAP.has(custom)) {
        return custom
    }
    return defaultFieldIconKey(field.type, field.config)
}

/** 解析字段展示用的图标组件 */
export function resolveFieldIcon(field: Pick<ProjectField, 'type' | 'config'>): Component {
    return ICON_MAP.get(resolveFieldIconKey(field)) ?? SlidersHorizontal
}
