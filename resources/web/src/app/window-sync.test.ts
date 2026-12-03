import {beforeEach, describe, expect, it, vi} from 'vitest'
import {ref} from 'vue'

const {broadcast, listeners, socket} = vi.hoisted(() => ({
    broadcast: vi.fn(),
    listeners: new Map<string, (payload: unknown) => void>(),
    socket: {dispatching: false},
}))
vi.mock('@/platform/env', () => ({isElectron: true}))
vi.mock('@/platform/electron', () => ({
    electronBroadcast: broadcast,
    electronListen: (channel: string, callback: (payload: unknown) => void) => listeners.set(channel, callback),
}))
vi.mock('@/realtime/socket', () => ({isSocketDispatching: () => socket.dispatching}))

const {putRecords, removeRecords, windowSync} = await import('./window-sync')

function receive(payload: unknown) {
    listeners.get('syncDispatch')!(payload)
}

beforeEach(() => {
    broadcast.mockClear()
    socket.dispatching = false
})

describe('windowSync', () => {
    it('广播写入结果，响应式对象拷贝成普通对象', () => {
        const remote = windowSync('a', {put: vi.fn<(list: {id: number}[]) => void>()})
        const item = ref({id: 1, name: 'x'})
        remote.put([item.value])
        expect(broadcast).toHaveBeenCalledWith('syncDispatch', {name: 'a', method: 'put', args: [[{id: 1, name: 'x'}]]})
    })

    it('收到后调同名函数，期间不再广播', () => {
        const put = vi.fn((list: {id: number}[]): void => remote.put(list))
        const remote = windowSync('b', {put})
        receive({name: 'b', method: 'put', args: [[{id: 2}]]})
        expect(put).toHaveBeenCalledWith([{id: 2}])
        expect(broadcast).not.toHaveBeenCalled()
        receive({name: 'b', method: 'missing', args: []})
        receive({name: 'none', method: 'put', args: []})
    })

    it('实时推送分发期间不广播', () => {
        const remote = windowSync('c', {remove: vi.fn<(ids: number[]) => void>()})
        socket.dispatching = true
        remote.remove([1])
        expect(broadcast).not.toHaveBeenCalled()
    })
})

describe('putRecords / removeRecords', () => {
    it('按键替换、追加、删除', () => {
        const list = ref([{id: 1, v: 'a'}, {id: 2, v: 'b'}])
        expect(putRecords(list, [{id: 2, v: 'c'}, {id: 3, v: 'd'}])).toBe(1)
        expect(list.value).toEqual([{id: 1, v: 'a'}, {id: 2, v: 'c'}, {id: 3, v: 'd'}])
        expect(removeRecords(list, ['a', 'd'], item => item.v)).toBe(2)
        expect(list.value).toEqual([{id: 2, v: 'c'}])
    })
})
