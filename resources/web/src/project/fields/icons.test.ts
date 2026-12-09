import {describe, expect, it} from 'vitest'
import {BadgeDollarSign, Calendar, CalendarClock, CircleDot, Hash, Type} from 'lucide-vue-next'
import {FIELD_ICON_PRESETS, defaultFieldIconKey, resolveFieldIcon, resolveFieldIconKey} from './icons'
import {FIELD_TYPES} from './types'

describe('project/fields/icons', () => {
    it('每个字段类型都有唯一的预设默认图标且在预设池内', () => {
        const presetKeys = new Set(FIELD_ICON_PRESETS.map(item => item.key))
        expect(presetKeys.size).toBe(FIELD_ICON_PRESETS.length)
        for (const type of FIELD_TYPES) {
            expect(presetKeys.has(defaultFieldIconKey(type))).toBe(true)
        }
        expect(defaultFieldIconKey('date', {include_time: false})).toBe('calendar')
        expect(defaultFieldIconKey('date', {include_time: true})).toBe('calendar-clock')
        expect(resolveFieldIcon({type: 'date', config: {include_time: false}})).toBe(Calendar)
        expect(resolveFieldIcon({type: 'date', config: {include_time: true}})).toBe(CalendarClock)
    })

    it('优先使用合法的 config.icon，非法或空值回退到类型默认图标', () => {
        expect(resolveFieldIconKey({type: 'number', config: {icon: 'badge-dollar-sign'}})).toBe('badge-dollar-sign')
        expect(resolveFieldIcon({type: 'number', config: {icon: 'badge-dollar-sign'}})).toBe(BadgeDollarSign)

        expect(resolveFieldIconKey({type: 'number', config: {}})).toBe('hash')
        expect(resolveFieldIcon({type: 'number', config: {}})).toBe(Hash)

        expect(resolveFieldIconKey({type: 'text', config: {icon: 'non-existent-icon'}})).toBe('type')
        expect(resolveFieldIcon({type: 'text', config: {icon: 'non-existent-icon'}})).toBe(Type)
        expect(resolveFieldIcon({type: 'select', config: {icon: ''}})).toBe(CircleDot)
    })
})
