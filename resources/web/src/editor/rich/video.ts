/**
 * 视频（行内，同旧版 TinyMCE 的媒体插件输出）
 * - 视频文件：<video controls="controls" width height><source src></video>
 * - 嵌入代码（如视频网站的分享代码）：<iframe src width height allowfullscreen>
 * - 地址只认 http(s) 与站内路径（内容会给别人看，挡住 javascript: 之类）
 */
import {mergeAttributes, Node} from '@tiptap/core'

export type VideoKind = 'video' | 'iframe'

export interface VideoAttrs {
    kind: VideoKind
    src: string
    width?: string | null
    height?: string | null
}

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        video: {
            insertVideo: (attrs: VideoAttrs) => ReturnType
        }
    }
}

const DEFAULT_WIDTH = '560'
const DEFAULT_HEIGHT = '314'

function safeSrc(src: string | null | undefined): string | null {
    const value = src?.trim()
    return value && /^(?:https?:)?\/\/|^\/(?!\/)/i.test(value) ? value : null
}

/** 用户填的内容：嵌入代码里取 iframe 的地址与尺寸，否则当作视频地址 */
export function parseVideoInput(input: string): VideoAttrs | null {
    const text = input.trim()
    if (!text) {
        return null
    }
    if (text.startsWith('<')) {
        const iframe = new DOMParser().parseFromString(text, 'text/html').querySelector('iframe[src]')
        const src = safeSrc(iframe?.getAttribute('src'))
        return iframe && src
            ? {
                    kind: 'iframe',
                    src,
                    width: iframe.getAttribute('width'),
                    height: iframe.getAttribute('height'),
                }
            : null
    }
    const src = safeSrc(text)
    return src ? {kind: 'video', src} : null
}

export const Video = Node.create({
    name: 'video',
    group: 'inline',
    inline: true,
    atom: true,
    draggable: true,
    addAttributes() {
        return {
            kind: {default: 'video', rendered: false},
            src: {default: null, rendered: false},
            width: {default: null},
            height: {default: null},
        }
    },
    parseHTML() {
        return [
            {
                tag: 'video',
                getAttrs: element => {
                    const src = safeSrc(element.getAttribute('src') || element.querySelector('source[src]')?.getAttribute('src'))
                    return src ? {kind: 'video', src} : false
                },
            },
            {
                tag: 'iframe[src]',
                getAttrs: element => {
                    const src = safeSrc(element.getAttribute('src'))
                    return src ? {kind: 'iframe', src} : false
                },
            },
        ]
    },
    renderHTML({node, HTMLAttributes}) {
        const src = node.attrs['src'] as string
        if (node.attrs['kind'] === 'iframe') {
            return ['iframe', mergeAttributes({src, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, allowfullscreen: 'allowfullscreen', frameborder: '0'}, HTMLAttributes)]
        }
        return ['video', mergeAttributes({controls: 'controls'}, HTMLAttributes), ['source', {src}]]
    },
    addNodeView() {
        // 编辑时视频 / 嵌入页不接管鼠标（content.css），点一下就能选中整个节点；只读时照常播放
        return ({node, HTMLAttributes}) => {
            const dom = document.createElement('span')
            dom.className = 'rich-video'
            const src = node.attrs['src'] as string
            const media = node.attrs['kind'] === 'iframe' ? document.createElement('iframe') : document.createElement('video')
            for (const [key, value] of Object.entries(HTMLAttributes)) {
                if (value != null) {
                    media.setAttribute(key, String(value))
                }
            }
            media.setAttribute('src', src)
            if (media instanceof HTMLIFrameElement) {
                media.width ||= DEFAULT_WIDTH
                media.height ||= DEFAULT_HEIGHT
                media.allowFullscreen = true
            } else {
                media.controls = true
            }
            dom.append(media)
            return {dom}
        }
    },
    addCommands() {
        return {
            insertVideo: attrs => ({commands}) => commands.insertContent({type: this.name, attrs}),
        }
    },
})
