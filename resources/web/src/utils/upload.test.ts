import {describe, expect, it} from 'vitest'
import {checkFile, clipboardFiles, createLimiter, isImageOnlyHtml, normalizeImageFile, preferHtmlPaste} from './upload'

function file(name: string, size: number, type = ''): File {
    return new File([new Uint8Array(size)], name, {type})
}

function mockTransfer(options: {files?: File[], items?: Array<{kind: string, getAsFile: () => File | null}>, html?: string}): DataTransfer {
    return {
        files: options.files ?? [],
        items: options.items ?? [],
        getData: (format: string) => format === 'text/html' ? (options.html ?? '') : '',
    } as unknown as DataTransfer
}

describe('checkFile', () => {
    it('扩展名不分大小写，空数组不限', () => {
        expect(checkFile(file('a.PNG', 1), {format: ['png']})).toBe('')
        expect(checkFile(file('a.gif', 1), {format: ['png', 'jpg']})).toBe('format')
        expect(checkFile(file('README', 1), {format: ['readme']})).toBe('format')
        expect(checkFile(file('a.gif', 1))).toBe('')
    })

    it('大小单位 KB，0 不限', () => {
        expect(checkFile(file('a.txt', 1024), {maxSize: 1})).toBe('')
        expect(checkFile(file('a.txt', 1025), {maxSize: 1})).toBe('size')
        expect(checkFile(file('a.txt', 1025), {maxSize: 0})).toBe('')
    })
})

describe('createLimiter', () => {
    it('同时最多跑 limit 个，失败的不卡住队列', async () => {
        const run = createLimiter(2)
        let active = 0
        let peak = 0
        const task = (fail: boolean) => () => {
            active++
            peak = Math.max(peak, active)
            return new Promise<number>((resolve, reject) => setTimeout(() => {
                active--
                if (fail) {
                    reject(new Error('fail'))
                } else {
                    resolve(1)
                }
            }, 5))
        }
        const results = await Promise.allSettled([run(task(false)), run(task(true)), run(task(false)), run(task(false)), run(task(false))])
        expect(peak).toBe(2)
        expect(results.map(item => item.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled'])
    })
})

describe('clipboardFiles', () => {
    it('优先读取 files，为空时兜底从 items 提取文件', () => {
        const png = file('image.png', 10, 'image/png')
        const webp = file('image.webp', 10, 'image/webp')
        expect(clipboardFiles(null)).toEqual([])
        expect(clipboardFiles(mockTransfer({files: [png], items: [{kind: 'file', getAsFile: () => webp}]}))).toEqual([png])
        expect(clipboardFiles(mockTransfer({
            items: [
                {kind: 'string', getAsFile: () => null},
                {kind: 'file', getAsFile: () => webp},
                {kind: 'file', getAsFile: () => null},
            ],
        }))).toEqual([webp])
    })
})

describe('isImageOnlyHtml', () => {
    it('识别浏览器右键复制网页图片生成的纯图片 HTML', () => {
        expect(isImageOnlyHtml('<meta charset="utf-8"><img src="https://chat.google.com/u/0/api/get_attachment_url?x=1" alt="image.png を表示しています">')).toBe(true)
        expect(isImageOnlyHtml('<html><body><!--StartFragment--><img src="https://example.com/a.webp" alt="preview"/><!--EndFragment--></body></html>')).toBe(true)
        expect(isImageOnlyHtml('<figure><a href="https://example.com"><img src="https://example.com/a.png"></a></figure>')).toBe(true)
        expect(isImageOnlyHtml('<style>img{max-width:100%}</style><div><img src="https://example.com/a.png"></div>')).toBe(true)
    })

    it('图文混排、表格、动画表情与非纯图片内容返回 false', () => {
        expect(isImageOnlyHtml('')).toBe(false)
        expect(isImageOnlyHtml('<p>hello</p>')).toBe(false)
        expect(isImageOnlyHtml('<p>说明文字<img src="https://example.com/a.png"></p>')).toBe(false)
        expect(isImageOnlyHtml('<table><tr><td>1</td></tr></table>')).toBe(false)
        expect(isImageOnlyHtml('<img class="emoticon" data-asset="images/emoji/1.gif" src="https://example.com/1.gif">')).toBe(false)
        expect(isImageOnlyHtml('<div><img src="https://example.com/a.png"><video src="a.mp4"></video></div>')).toBe(false)
    })
})

describe('preferHtmlPaste', () => {
    it('网页复制单图时走本地图片文件，复制表格或图文混排时保留 HTML', () => {
        const png = file('image.png', 10, 'image/png')
        const pdf = file('doc.pdf', 10, 'application/pdf')
        expect(preferHtmlPaste(mockTransfer({html: '<p>hi</p>'}), [])).toBe(true)
        expect(preferHtmlPaste(mockTransfer({html: '<p>hi</p>'}), [pdf])).toBe(false)
        expect(preferHtmlPaste(mockTransfer({}), [png])).toBe(false)
        expect(preferHtmlPaste(mockTransfer({html: '<meta charset="utf-8"><img src="https://chat.google.com/x" alt="image.png を表示しています">'}), [png])).toBe(false)
        expect(preferHtmlPaste(mockTransfer({html: '<table><tr><td>A1</td></tr></table>'}), [png])).toBe(true)
        expect(preferHtmlPaste(mockTransfer({html: '<p>看图<img src="https://example.com/a.png"></p>'}), [png])).toBe(true)
    })
})

describe('normalizeImageFile', () => {
    const allowed = ['jpg', 'jpeg', 'webp', 'gif', 'png']

    it('已有合法后缀原样返回，缺失或非标准后缀按 MIME 补齐', () => {
        const valid = file('photo.WEBP', 10, 'image/webp')
        expect(normalizeImageFile(valid, allowed)).toBe(valid)

        const noExt = normalizeImageFile(file('clipboard', 10, 'image/png'), allowed)
        expect(noExt.name).toBe('clipboard.png')
        expect(noExt.type).toBe('image/png')

        const emptyName = normalizeImageFile(file('', 10, 'image/webp'), allowed)
        expect(emptyName.name).toBe('image.webp')

        const jfif = normalizeImageFile(file('pic.jfif', 10, 'image/jpeg'), allowed)
        expect(jfif.name).toBe('pic.jpg')

        const unsupported = file('pic.avif', 10, 'image/avif')
        expect(normalizeImageFile(unsupported, allowed)).toBe(unsupported)
    })
})
