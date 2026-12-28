import {describe, expect, it} from 'vitest'
import {isSafeUrl, sanitizeHtml, sanitizeMarkdownHtml} from './sanitize'

describe('isSafeUrl', () => {
    it('允许安全协议与相对路径', () => {
        expect(isSafeUrl('http://example.com/a')).toBe(true)
        expect(isSafeUrl('https://example.com/a?x=1#y')).toBe(true)
        expect(isSafeUrl('mailto:test@example.com')).toBe(true)
        expect(isSafeUrl('tel:+8613800138000')).toBe(true)
        expect(isSafeUrl('dootask://link/task?id=1')).toBe(true)
        expect(isSafeUrl('/uploads/a.png')).toBe(true)
        expect(isSafeUrl('./a.png')).toBe(true)
        expect(isSafeUrl('../a.png')).toBe(true)
        expect(isSafeUrl('#section-1')).toBe(true)
        expect(isSafeUrl('images/emoticon/pack/a.png')).toBe(true)
    })

    it('仅对图片允许安全位图 data URL，禁止 SVG 与 HTML data URL', () => {
        const png = 'data:image/png;base64,iVBORw0KGgo='
        const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
        const webp = 'data:image/webp;base64,UklGRh4AAABXRUJQ'
        const svg = 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'
        expect(isSafeUrl(png, {allowDataImage: true})).toBe(true)
        expect(isSafeUrl(gif, {allowDataImage: true})).toBe(true)
        expect(isSafeUrl(webp, {allowDataImage: true})).toBe(true)
        expect(isSafeUrl(png, {allowDataImage: false})).toBe(false)
        expect(isSafeUrl(svg, {allowDataImage: true})).toBe(false)
        expect(isSafeUrl('data:text/html,<script>alert(1)</script>', {allowDataImage: true})).toBe(false)
    })

    it('拦截危险协议、控制字符绕过与协议相对地址', () => {
        expect(isSafeUrl('javascript:alert(1)')).toBe(false)
        expect(isSafeUrl('JAVASCRIPT:alert(1)')).toBe(false)
        expect(isSafeUrl('  java\tscript:alert(1)')).toBe(false)
        expect(isSafeUrl('\u0001javascript:alert(1)')).toBe(false)
        expect(isSafeUrl('vbscript:msgbox(1)')).toBe(false)
        expect(isSafeUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe(false)
        expect(isSafeUrl('//evil.com/a.js')).toBe(false)
        expect(isSafeUrl('')).toBe(false)
    })
})

describe('sanitizeHtml', () => {
    it('彻底移除危险标签及其内容', () => {
        const dirty = [
            '<p>正常内容</p>',
            '<script>alert(1)</script>',
            '<SCRIPT SRC="https://evil.com/x.js"></SCRIPT>',
            '<iframe src="https://evil.com" srcdoc="<script>alert(1)</script>"></iframe>',
            '<object data="https://evil.com/x.swf"></object>',
            '<embed src="https://evil.com/x.swf">',
            '<form action="https://evil.com"><input name="p"></form>',
            '<style>body{display:none}</style>',
            '<link rel="stylesheet" href="https://evil.com/a.css">',
            '<meta http-equiv="refresh" content="0;url=https://evil.com">',
            '<base href="https://evil.com/">',
            '<svg onload="alert(1)"><script>alert(2)</script><circle r="10"/></svg>',
            '<noscript><img src="x" onerror="alert(1)"></noscript>',
            '<template><script>alert(1)</script></template>',
        ].join('')
        const clean = sanitizeHtml(dirty)
        expect(clean).toBe('<p>正常内容</p>')
    })

    it('剥离所有 on* 事件属性与危险协议 URL', () => {
        const clean = sanitizeHtml(
            '<p onclick="alert(1)" onmouseover="alert(2)">文本</p>'
            + '<a href="javascript:alert(1)" target="_blank">坏链接</a>'
            + '<a href="&#x6a;avascript:alert(1)">实体绕过</a>'
            + '<a href="vbscript:msgbox(1)">vbs</a>'
            + '<a href="data:text/html,<script>alert(1)</script>">data</a>'
            + '<img src="https://a.com/1.png" onerror="alert(1)" onload="alert(2)">'
            + '<img src="javascript:alert(1)" onerror="alert(2)">'
            + '<img src="data:image/svg+xml;base64,PHN2Zy8+">'
            + '<img src="https://a.com/2.png" data-failed-src="javascript:alert(1)">',
        )
        expect(clean).not.toMatch(/\bon\w+\s*=/i)
        expect(clean).not.toContain('javascript:')
        expect(clean).not.toContain('vbscript:')
        expect(clean).not.toContain('data:text/html')
        expect(clean).not.toContain('data:image/svg+xml')
        expect(clean).toContain('<p>文本</p>')
        expect(clean).toContain('<a>坏链接</a>')
        expect(clean).toContain('<a>实体绕过</a>')
        expect(clean).toContain('<img src="https://a.com/1.png">')
        expect(clean).toContain('<img src="https://a.com/2.png">')
    })

    it('过滤危险内联 style，保留合法尺寸与排版样式', () => {
        const clean = sanitizeHtml(
            '<img src="https://a.com/1.png" style="width:220px;height:110px;background:url(javascript:alert(1));position:fixed">'
            + '<span style="width:expression(alert(1));color:\\65xpression(1)">x</span>'
            + '<p style="text-align:center;color:red">ok</p>',
        )
        expect(clean).toContain('<img src="https://a.com/1.png" style="width:220px;height:110px">')
        expect(clean).toContain('<span>x</span>')
        expect(clean).toContain('<p style="text-align:center;color:red">ok</p>')
    })

    it('保留全部合法聊天富文本标签、提及、胶囊、表情包、待办与微应用属性', () => {
        const html = [
            '<p><strong>加粗</strong><em>斜体</em><u>下划线</u><s>删除</s><sub>1</sub><sup>2</sup></p>',
            '<span class="mention me" data-id="7">@我</span>',
            '<span class="mention task" data-id="99">#修复漏洞</span>',
            '<span class="mention okr" data-id="12">OKR</span>',
            '<span class="mention" data-denotation-char="@" data-id="3" data-value="张三">@张三</span>',
            '<a class="mention file" href="https://a.com/single/file/abc" target="_blank">~文档.pdf</a>',
            '<a class="mention report" href="https://a.com/single/report/detail/xyz" target="_blank">%周报</a>',
            '<span data-quick-key="k1">收到</span>',
            '<span class="mark-color mark-set">/help</span>',
            '<div class="open-micro-app" data-app-id="approve" data-app-key="detail" data-app-query="{&quot;id&quot;:1}">审批</div>',
            '<img class="emoticon" data-asset="pack1" data-name="赞" src="images/emoticon/pack1/ok.png">',
            '<img class="browse" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" data-failed-src="https://a.com/p.png" original-width="400" original-height="200">',
            '<ol><li data-list="checked">已完成</li><li data-list="unchecked">待办</li></ol>',
            '<blockquote><pre><code>const a = 1</code></pre></blockquote>',
            '<table><thead><tr><th>列</th></tr></thead><tbody><tr><td colspan="1">值</td></tr></tbody></table>',
        ].join('')
        const clean = sanitizeHtml(html)
        expect(clean).toContain('<span class="mention me" data-id="7">@我</span>')
        expect(clean).toContain('<span class="mention task" data-id="99">#修复漏洞</span>')
        expect(clean).toContain('<span class="mention okr" data-id="12">OKR</span>')
        expect(clean).toContain('data-denotation-char="@"')
        expect(clean).toContain('data-value="张三"')
        expect(clean).toContain('<a class="mention file" href="https://a.com/single/file/abc" target="_blank">~文档.pdf</a>')
        expect(clean).toContain('<a class="mention report" href="https://a.com/single/report/detail/xyz" target="_blank">%周报</a>')
        expect(clean).toContain('<span data-quick-key="k1">收到</span>')
        expect(clean).toContain('<span class="mark-color mark-set">/help</span>')
        expect(clean).toContain('data-app-id="approve"')
        expect(clean).toContain('data-app-key="detail"')
        expect(clean).toContain('data-app-query="{&quot;id&quot;:1}"')
        expect(clean).toContain('data-asset="pack1"')
        expect(clean).toContain('data-name="赞"')
        expect(clean).toContain('data-failed-src="https://a.com/p.png"')
        expect(clean).toContain('original-width="400"')
        expect(clean).toContain('<li data-list="checked">已完成</li>')
        expect(clean).toContain('<table><thead><tr><th>列</th></tr></thead><tbody><tr><td colspan="1">值</td></tr></tbody></table>')
    })

    it('防御 MathML mXSS 载荷（非 Markdown 模式直接丢弃 math，Markdown 模式剥离 mtext 内恶意子节点）', () => {
        const mxss = '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;"></table></mtext></math>'
        expect(sanitizeHtml(mxss)).toBe('')
        const mdClean = sanitizeMarkdownHtml(mxss)
        expect(mdClean).not.toContain('onerror')
        expect(mdClean).not.toContain('<style')
        expect(mdClean).not.toContain('<mglyph')
        expect(mdClean).not.toContain('<img')
    })
})

describe('sanitizeMarkdownHtml', () => {
    it('保留任务列表 checkbox，但丢弃其他类型 input', () => {
        const clean = sanitizeMarkdownHtml(
            '<ul><li><input type="checkbox" checked onclick="alert(1)"> 已完成</li></ul>'
            + '<input type="text" value="hack">'
            + '<input type="image" src="x" onerror="alert(1)">',
        )
        expect(clean).toContain('<input type="checkbox" disabled="" checked="">')
        expect(clean).not.toContain('onclick')
        expect(clean).not.toContain('type="text"')
        expect(clean).not.toContain('type="image"')
    })

    it('仅允许 .katex-html 内的纯几何 SVG，拦截任意恶意 SVG（含伪造 .katex-html）', () => {
        const legitimate = '<span class="katex-html" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" width="10em" height="1em" viewBox="0 0 100 10"><path d="M0 0h100"></path></svg></span>'
        expect(sanitizeMarkdownHtml(legitimate)).toContain('<svg ')
        expect(sanitizeMarkdownHtml(legitimate)).toContain('<path d="M0 0h100">')

        const forgedEvent = '<span class="katex-html"><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><path d="M0 0"></path></svg></span>'
        expect(sanitizeMarkdownHtml(forgedEvent)).not.toContain('<svg')

        const forgedForeign = '<span class="katex-html"><svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe src="https://evil.com"></iframe></foreignObject></svg></span>'
        expect(sanitizeMarkdownHtml(forgedForeign)).not.toContain('<svg')
        expect(sanitizeMarkdownHtml(forgedForeign)).not.toContain('<iframe')
    })

    it('保留 KaTeX \\vec{v} 的带安全 style 的几何 SVG，并拦截/剥离 SVG 上的恶意 style', () => {
        const katexVec = '<span class="katex-html" aria-hidden="true">'
            + '<span class="overlay" style="height:0.714em;width:0.471em;">'
            + '<svg xmlns="http://www.w3.org/2000/svg" width="0.471em" height="0.714em" style="width:0.471em" viewBox="0 0 471 714" preserveAspectRatio="xMinYMin">'
            + '<path d="M377 20H213l-171-1"></path>'
            + '</svg></span></span>'
        const cleanVec = sanitizeMarkdownHtml(katexVec)
        expect(cleanVec).toContain('<svg ')
        expect(cleanVec).toContain('style="width:0.471em"')
        expect(cleanVec).toContain('<path d="M377 20H213l-171-1">')

        const mixedStyleSvg = '<span class="katex-html">'
            + '<svg xmlns="http://www.w3.org/2000/svg" width="0.471em" height="0.714em" style="width:0.471em;position:fixed;background:url(javascript:alert(1));height:expression(alert(1))" viewBox="0 0 471 714">'
            + '<path d="M0 0h10"></path>'
            + '</svg></span>'
        const cleanMixed = sanitizeMarkdownHtml(mixedStyleSvg)
        expect(cleanMixed).toContain('<svg ')
        expect(cleanMixed).toContain('style="width:0.471em"')
        expect(cleanMixed).not.toContain('position:fixed')
        expect(cleanMixed).not.toContain('url(')
        expect(cleanMixed).not.toContain('expression')
        expect(cleanMixed).not.toContain('javascript:')

        const purelyMaliciousStyleSvg = '<span class="katex-html">'
            + '<svg xmlns="http://www.w3.org/2000/svg" style="background:url(https://evil.com/x);position:fixed;width:expression(alert(1))">'
            + '<path d="M0 0h10"></path>'
            + '</svg></span>'
        const cleanMalicious = sanitizeMarkdownHtml(purelyMaliciousStyleSvg)
        expect(cleanMalicious).not.toContain('style=')
        expect(cleanMalicious).not.toContain('url(')
        expect(cleanMalicious).not.toContain('position:fixed')
        expect(cleanMalicious).not.toContain('expression')
    })

    it('图片自动包 .image-box，外链补 target/rel，dootask:// 链接保持站内打开并规范化协议大小写', () => {
        const clean = sanitizeMarkdownHtml(
            '<p><img src="https://a.com/1.png" alt="图">'
            + '<a href="https://a.com">外链</a>'
            + '<a href="dootask://link/task" class="deeplink-chip">任务</a>'
            + '<a href="DOOTASK://file/YWJj">大写深链</a>'
            + '<a href="DooTask://task/3/8">混合大小写深链</a></p>',
        )
        expect(clean).toContain('<div class="image-box"><img src="https://a.com/1.png" alt="图"></div>')
        expect(clean).toContain('<a href="https://a.com" target="_blank" rel="noopener noreferrer">外链</a>')
        expect(clean).toContain('<a href="dootask://link/task" class="deeplink-chip">任务</a>')
        expect(clean).toContain('<a href="dootask://file/YWJj">大写深链</a>')
        expect(clean).toContain('<a href="dootask://task/3/8">混合大小写深链</a>')
        expect(sanitizeHtml('<a href="DOOTASK://link/calendar">日历</a>')).toBe('<a href="dootask://link/calendar">日历</a>')
    })

    /* eslint-disable local/no-hardcoded-color -- 测试内联样式边框颜色白名单与拦截 */
    it('保留 KaTeX array 竖线与边框颜色样式，同时拦截非法边框属性值', () => {
        const katexArray = '<span class="katex-html" aria-hidden="true">'
            + '<span class="vertical-separator" style="height:2.4em;border-right-width:0.04em;border-right-style:solid;border-right-color:currentcolor;margin:0 -0.02em;vertical-align:-0.95em;"></span>'
            + '<span class="vertical-separator" style="border-left-style:dashed;border-top-style:dotted;border-bottom-style:double;border-left-color:#333;border-top-color:rgb(255, 0, 0);border-bottom-color:rgba(0, 0, 0, 0.5);"></span>'
            + '</span>'
        const clean = sanitizeMarkdownHtml(katexArray)
        expect(clean).toContain('border-right-style:solid')
        expect(clean).toContain('border-right-color:currentcolor')
        expect(clean).toContain('border-left-style:dashed')
        expect(clean).toContain('border-top-style:dotted')
        expect(clean).toContain('border-bottom-style:double')
        expect(clean).toContain('border-left-color:#333')
        expect(clean).toContain('border-top-color:rgb(255, 0, 0)')
        expect(clean).toContain('border-bottom-color:rgba(0, 0, 0, 0.5)')

        const malicious = '<span style="border-right-style:url(https://evil.com/x);border-left-style:solid dashed;border-top-color:expression(alert(1));border-bottom-color:var(--x)">x</span>'
        expect(sanitizeMarkdownHtml(malicious)).toBe('<span>x</span>')
    })
    /* eslint-enable local/no-hardcoded-color */
})
