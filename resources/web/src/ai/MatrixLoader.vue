<script setup lang="ts">
/**
 * 点阵加载：3×3 圆点沿对角线依次亮起，循环扫过；大小跟字号（1em），颜色跟文字（currentColor）
 * - 按文字基线定位而非按框居中：外层块与旁边文字同行高、同基线，点阵下沿压到基线下 0.125em，
 *   中心落在基线上 0.375em，正好是汉字和大写字母的视觉中线，换字体也不偏
 *   （inline-block 加 overflow-hidden，基线固定取下边缘，不受里面空网格影响）
 * - 减少动态效果时放慢
 */
const DOTS = Array.from({length: 9}, (_, index) => (Math.floor(index / 3) + index % 3) * 0.15)
</script>

<template>
    <span class="block shrink-0" role="presentation">
        <span class="inline-block size-[1em] overflow-hidden align-[-0.125em]">
            <span class="grid size-full grid-cols-3 gap-[0.125em]">
                <i v-for="(delay, index) in DOTS" :key="index" class="matrix-dot rounded-full bg-current" :style="{animationDelay: `${delay}s`}" />
            </span>
        </span>
    </span>
</template>

<style scoped>
.matrix-dot {
    opacity: 0.15;
    animation: matrix-dot 1.2s ease-in-out infinite;
}

@keyframes matrix-dot {
    0%, 60%, 100% {
        opacity: 0.15;
    }
    25% {
        opacity: 1;
    }
}

@media (prefers-reduced-motion: reduce) {
    .matrix-dot {
        animation-duration: 3s;
    }
}
</style>
