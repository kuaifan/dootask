import {describe, expect, it} from 'vitest'
import {groupConflicts, type ConflictTask} from './conflicts'

function conflict(id: number, projectId: number, owners: number[], assists: number[] = []): ConflictTask {
    return {
        id,
        name: `任务${id}`,
        project_id: projectId,
        project_name: `项目${projectId}`,
        start_at: '2026-11-16 09:00:00',
        end_at: '2026-11-16 18:00:00',
        task_user: [...owners.map(userid => ({userid, owner: 1})), ...assists.map(userid => ({userid, owner: 0}))],
    }
}

describe('groupConflicts', () => {
    it('按负责人、再按项目分组', () => {
        const tasks = [conflict(1, 10, [1]), conflict(2, 20, [1, 2]), conflict(3, 10, [1])]
        expect(groupConflicts([1, 2], tasks)).toEqual([
            {userid: 1, projects: [
                {project_id: 10, project_name: '项目10', list: [tasks[0], tasks[2]]},
                {project_id: 20, project_name: '项目20', list: [tasks[1]]},
            ]},
            {userid: 2, projects: [{project_id: 20, project_name: '项目20', list: [tasks[1]]}]},
        ])
    })

    it('只是协助人、没有冲突的负责人不出现', () => {
        expect(groupConflicts([3, 4], [conflict(1, 10, [1], [3])])).toEqual([])
    })
})
