/**
 * 表单校验与 DooForm / DooFormItem 之间的上下文
 *
 * 规则：
 * {required: true, message: '请输入名称'}               必填：undefined / null / '' / 空数组算空
 * {type: 'string' | 'number' | 'array' | 'email' | 'url'} 类型
 * {min: 6, max: 20} / {len: 6}                          字符串、数组按长度，数字按大小
 * {pattern: /^\d+$/}                                    正则
 * {validator: value => ...}                             自定义：返回提示文字或 false 为不通过（false 用 message），也可返回 Promise；
 *                                                       抛错 / reject 时用错误信息。写了 validator 时同一条规则里的 required、type 等不再检查
 * trigger: 'blur' | 'change' | ['blur', 'change']：何时自动校验；不写则失焦和改值都校验，提交时总是校验
 * message：不通过时的提示，不写则用通用提示；文字由调用方翻译好再传入
 *
 * 非必填且值为空时跳过除 validator 外的检查
 */
import type {ComputedRef, InjectionKey, Ref} from 'vue'
import {$L} from '@/i18n'

export type FormTrigger = 'blur' | 'change'

export type ValidatorResult = string | boolean | void

export interface FormRule {
    required?: boolean
    message?: string
    type?: 'string' | 'number' | 'array' | 'email' | 'url'
    min?: number
    max?: number
    len?: number
    pattern?: RegExp
    validator?: (value: unknown) => ValidatorResult | Promise<ValidatorResult>
    trigger?: FormTrigger | FormTrigger[]
}

export type FormRules = Record<string, FormRule | FormRule[]>

export type LabelPosition = 'right' | 'left' | 'top'

export interface FormItemHandle {
    prop?: string
    /** trigger 为 blur / change 时只跑对应的规则，不传为提交时的完整校验 */
    validate(trigger?: FormTrigger): Promise<boolean>
    resetField(): void
    clearValidate(): void
}

export interface FormContext {
    model?: Record<string, unknown>
    rules: ComputedRef<FormRules>
    position: ComputedRef<LabelPosition>
    inline: ComputedRef<boolean>
    /** 标签列宽度（px）；标签在上时为 undefined */
    labelColumnWidth: ComputedRef<number | undefined>
    addItem(item: FormItemHandle): () => void
    setLabelWidth(item: FormItemHandle, width: number): void
}

export const formKey: InjectionKey<FormContext> = Symbol('DooForm')

/** 表单项给里面的控件：出错时输入框描边变红；子表单提供 null，它的表单项照常占标签列 */
export const formItemKey: InjectionKey<{error: Ref<boolean>} | null> = Symbol('DooFormItem')

const TYPE_CHECKS: Record<NonNullable<FormRule['type']>, (value: unknown) => boolean> = {
    string: value => typeof value === 'string',
    number: value => typeof value === 'number' && !Number.isNaN(value),
    array: value => Array.isArray(value),
    email: value => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
    url: value => typeof value === 'string' && /^(https?:)?\/\/[^\s/$.?#].[^\s]*$/i.test(value),
}

export function isEmptyValue(value: unknown): boolean {
    return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)
}

/** 规则是否在该时机触发；trigger 为空（提交时整体校验）总是触发 */
export function matchTrigger(rule: FormRule, trigger?: FormTrigger): boolean {
    return !trigger || !rule.trigger || ([] as FormTrigger[]).concat(rule.trigger).includes(trigger)
}

function sizeOf(value: unknown): number {
    if (typeof value === 'number') {
        return value
    }
    return typeof value === 'string' || Array.isArray(value) ? value.length : 0
}

function checkRule(rule: FormRule, value: unknown): boolean {
    const empty = isEmptyValue(value)
    if (empty) {
        return !rule.required
    }
    if (rule.type && !TYPE_CHECKS[rule.type](value)) {
        return false
    }
    const size = sizeOf(value)
    if ((rule.len !== undefined && size !== rule.len) || (rule.min !== undefined && size < rule.min) || (rule.max !== undefined && size > rule.max)) {
        return false
    }
    if (rule.pattern) {
        rule.pattern.lastIndex = 0
        return rule.pattern.test(String(value))
    }
    return true
}

async function runValidator(rule: FormRule, value: unknown): Promise<string> {
    const fallback = rule.message || $L('输入有误')
    try {
        const result = await rule.validator!(value)
        if (typeof result === 'string') {
            return result
        }
        return result === false ? fallback : ''
    } catch (error) {
        return (error instanceof Error && error.message) || fallback
    }
}

/** 依次检查规则，返回第一条不通过的提示；全部通过返回空字符串 */
export async function validateRules(rules: FormRule[], value: unknown): Promise<string> {
    for (const rule of rules) {
        if (rule.validator) {
            const message = await runValidator(rule, value)
            if (message) {
                return message
            }
        } else if (!checkRule(rule, value)) {
            return rule.message || (rule.required && isEmptyValue(value) ? $L('此项为必填') : $L('输入有误'))
        }
    }
    return ''
}

/** 按路径取值：a.b、list.0.name */
export function getByPath(object: unknown, path: string): unknown {
    return path.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], object)
}

/** 按路径写值，中间层不存在时不写 */
export function setByPath(object: unknown, path: string, value: unknown): void {
    const keys = path.split('.')
    const last = keys.pop()!
    const target = keys.length ? getByPath(object, keys.join('.')) : object
    if (target && typeof target === 'object') {
        (target as Record<string, unknown>)[last] = value
    }
}
