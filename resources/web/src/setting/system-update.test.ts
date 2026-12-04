import {describe, expect, it, vi} from 'vitest'
import {rollbackCommand, stageLabel, stageState, taskDuration, UPDATE_STAGES} from './system-update'

vi.mock('@/i18n', () => ({$L: (text: string, ...args: unknown[]) => args.reduce<string>((s, arg) => s.replace('(*)', String(arg)), text)}))

describe('系统更新进度', () => {
    it('阶段状态：之前完成、当前进行或失败、之后等待', () => {
        expect(UPDATE_STAGES).toContain('pulling_images')
        expect(stageLabel('pulling_images')).toBe('拉取镜像')

        const imageTask = {status: 'running' as const, stage: 'pulling_images'}
        expect(stageState('fetching', imageTask)).toBe('finish')
        expect(stageState('pulling_images', imageTask)).toBe('process')
        expect(stageState('backup', imageTask)).toBe('wait')
        expect(stageState('pulling_images', {...imageTask, status: 'failed'})).toBe('error')

        const task = {status: 'running' as const, stage: 'pulling'}
        expect(stageState('pulling_images', task)).toBe('finish')
        expect(stageState('backup', task)).toBe('finish')
        expect(stageState('pulling', task)).toBe('process')
        expect(stageState('composer', task)).toBe('wait')
        expect(stageState('pulling', {...task, status: 'failed'})).toBe('error')
        expect(stageState('verifying', {status: 'success', stage: 'done'})).toBe('finish')
    })

    it('用时 mm:ss，没结束算到当前', () => {
        expect(taskDuration({started_at: 100}, 225)).toBe('02:05')
        expect(taskDuration({started_at: 100, finished_at: 160}, 999)).toBe('01:00')
        expect(taskDuration({}, 999)).toBe('')
    })

    it('回滚命令取提交前 12 位', () => {
        expect(rollbackCommand({from_commit: '0123456789abcdef'})).toBe('git reset --hard 0123456789ab')
        expect(rollbackCommand({})).toBe('git reset --hard <commit>')
    })
})
