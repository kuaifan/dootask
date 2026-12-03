import {readFileSync} from 'node:fs'
import path from 'node:path'
import {describe, expect, it} from 'vitest'
import {deepLinkIds, deepLinkRoute} from './deep-links'
import {router} from './router'

/** page-links.yaml 里 links: 下两空格缩进的一级 key */
function yamlIds(): string[] {
    const yaml = readFileSync(path.resolve(__dirname, '../../../ai-kb/_meta/page-links.yaml'), 'utf8')
    const ids: string[] = []
    let inLinks = false
    for (const line of yaml.split('\n')) {
        if (/^links:\s*$/.test(line)) {
            inLinks = true
            continue
        }
        if (inLinks && /^\S/.test(line)) {
            inLinks = false
        }
        const match = inLinks ? /^ {2}([a-z_]+):\s*$/.exec(line) : null
        if (match) {
            ids.push(match[1]!)
        }
    }
    return ids
}

describe('深链目录', () => {
    it('与 ai-kb 的 page-links.yaml id 集合一致', () => {
        const ids = yamlIds()
        expect(ids.length).toBeGreaterThan(0)
        expect([...deepLinkIds()].sort()).toEqual([...ids].sort())
    })

    it('每个深链都指向存在的路由', () => {
        for (const id of deepLinkIds()) {
            const route = deepLinkRoute(id)
            expect(router.hasRoute(route.name!), id).toBe(true)
            expect(router.resolve(route).matched.length, id).toBeGreaterThan(0)
        }
    })
})
