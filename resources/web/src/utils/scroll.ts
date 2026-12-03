/**
 * 只在指定的横向滚动区里把某一项滚进可见范围（如面包屑、分类标签）
 * - 不用 scrollIntoView：它会连带滚动所有外层容器（overflow: hidden 的也会被脚本滚动），移动端整页会被横向推一下再弹回
 */
export function scrollIntoViewX(container: HTMLElement, item: Element): void {
    const box = container.getBoundingClientRect()
    const {left, right} = item.getBoundingClientRect()
    if (left < box.left) {
        container.scrollLeft -= box.left - left
    } else if (right > box.right) {
        container.scrollLeft += Math.min(right - box.right, left - box.left)
    }
}
