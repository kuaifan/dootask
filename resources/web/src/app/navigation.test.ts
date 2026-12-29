import {describe, expect, it} from 'vitest'
import {backSteps, canTurnToBack, isBackPage} from './navigation'

describe('isBackPage', () => {
    const page = (fullPath: string) => {
        const [path, query = ''] = fullPath.split('?')
        return {path, fullPath, hasQuery: query !== ''}
    }

    it('目标不带参数时同一路径算上一页（忽略上一页地址里的参数）', () => {
        expect(isBackPage('/manage/task/12', page('/manage/task/12'))).toBe(true)
        expect(isBackPage('/manage/task/12?navActive=log', page('/manage/task/12'))).toBe(true)
        expect(isBackPage('/manage/dialog/5#top', page('/manage/dialog/5'))).toBe(true)
    })

    it('目标带参数时地址完全相同才算', () => {
        expect(isBackPage('/manage/apps/okr/details?id=3', page('/manage/apps/okr/details?id=3'))).toBe(true)
        expect(isBackPage('/manage/apps/okr/details?id=3', page('/manage/apps/okr/details?id=4'))).toBe(false)
        expect(isBackPage('/manage/dialog/5', page('/manage/dialog/5?msg=9'))).toBe(false)
    })

    it('不同页面或没有上一页', () => {
        expect(isBackPage('/manage/task/12', page('/manage/task/13'))).toBe(false)
        expect(isBackPage('/manage/task/12', page('/manage/task/1'))).toBe(false)
        expect(isBackPage(null, page('/manage/task/12'))).toBe(false)
        expect(isBackPage(undefined, page('/manage/task/12'))).toBe(false)
    })
})

describe('backSteps', () => {
    const isFile = (path: string) => path.startsWith('/manage/file')

    it('穿过连续的同类页面找到目标', () => {
        const below = ['/manage/file/3', '/manage/file/2', '/manage/file/1', '/manage/application']
        expect(backSteps(below, '/manage/file/3', isFile)).toBe(1)
        expect(backSteps(below, '/manage/file/1', isFile)).toBe(3)
    })

    it('中间隔着别的页面、查不到的历史或根本没有时为 0', () => {
        expect(backSteps(['/manage/file/2', '/manage/dashboard', '/manage/file/1'], '/manage/file/1', isFile)).toBe(0)
        expect(backSteps(['/manage/file/2', undefined, '/manage/file/1'], '/manage/file/1', isFile)).toBe(0)
        expect(backSteps(['/manage/file/2'], '/manage/file/9', isFile)).toBe(0)
        expect(backSteps([], '/manage/file/1', isFile)).toBe(0)
    })

    it('不穿过任何页面时只认上一页', () => {
        expect(backSteps(['/manage/file/1'], '/manage/file/1', () => false)).toBe(1)
        expect(backSteps(['/manage/file/2', '/manage/file/1'], '/manage/file/1', () => false)).toBe(0)
    })
})

describe('canTurnToBack', () => {
    const base = {
        replace: false,
        portrait: true,
        shellActive: false,
        arrivedLength: 10,
        historyLength: 10,
        blocked: false,
    }

    it('竖屏普通页面在历史未增长且未被拦截时允许转为后退', () => {
        expect(canTurnToBack(base)).toBe(true)
        expect(canTurnToBack({...base, arrivedLength: 50, historyLength: 50})).toBe(true)
    })

    it('桌面端（非竖屏）一律不转为后退', () => {
        expect(canTurnToBack({...base, portrait: false})).toBe(false)
        expect(canTurnToBack({...base, portrait: false, arrivedLength: 50, historyLength: 50})).toBe(false)
    })

    it('原地替换、共享 WebView、历史有变化或被微应用拦截时一律不转为后退', () => {
        expect(canTurnToBack({...base, replace: true})).toBe(false)
        expect(canTurnToBack({...base, shellActive: true})).toBe(false)
        expect(canTurnToBack({...base, blocked: true})).toBe(false)
        expect(canTurnToBack({...base, arrivedLength: null})).toBe(false)
        expect(canTurnToBack({...base, historyLength: 11})).toBe(false)
    })
})
