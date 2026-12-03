/** 页面的 ARIA 快照：YAML 文本 + 可交互元素的 ref（e1、e2…）与元素的对应 */
export interface AriaSnapshot {
    text: string
    elements: Map<string, Element>
    refs: Map<Element, string>
}

export function buildSnapshot(root?: Element, options?: {mode?: 'ai'}): AriaSnapshot
