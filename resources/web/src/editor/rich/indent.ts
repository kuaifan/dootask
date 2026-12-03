/**
 * 缩进（同旧版 TinyMCE）：段落 / 标题写 style="padding-left: 40px;"，每级 40px；在列表里则改列表层级
 */
import {Extension, type CommandProps} from '@tiptap/core'

const STEP = 40
const MAX_LEVEL = 10
const TYPES = ['paragraph', 'heading']
const LIST_ITEMS = ['listItem', 'taskItem']

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        indent: {
            indent: () => ReturnType
            outdent: () => ReturnType
        }
    }
}

function inListItem({editor}: CommandProps): string | null {
    return LIST_ITEMS.find(name => editor.isActive(name)) ?? null
}

function shift(delta: number) {
    return (props: CommandProps): boolean => {
        const item = inListItem(props)
        if (item) {
            return delta > 0 ? props.commands.sinkListItem(item) : props.commands.liftListItem(item)
        }
        const {tr, state, dispatch} = props
        const {from, to} = state.selection
        let changed = false
        state.doc.nodesBetween(from, to, (node, pos) => {
            if (!TYPES.includes(node.type.name)) {
                return true
            }
            const current = Number(node.attrs['indent']) || 0
            const level = Math.min(MAX_LEVEL, Math.max(0, current + delta))
            if (level !== current) {
                tr.setNodeMarkup(pos, undefined, {...node.attrs, indent: level})
                changed = true
            }
            return false
        })
        if (changed) {
            dispatch?.(tr)
        }
        return changed
    }
}

export const Indent = Extension.create({
    name: 'indent',
    addGlobalAttributes() {
        return [{
            types: TYPES,
            attributes: {
                indent: {
                    default: 0,
                    parseHTML: element => Math.min(MAX_LEVEL, Math.round((Number.parseFloat(element.style.paddingLeft) || 0) / STEP)),
                    renderHTML: ({indent}) => indent ? {style: `padding-left: ${Number(indent) * STEP}px;`} : {},
                },
            },
        }]
    },
    addCommands() {
        return {
            indent: () => shift(1),
            outdent: () => shift(-1),
        }
    },
})
