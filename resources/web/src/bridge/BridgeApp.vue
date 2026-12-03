<script setup lang="ts">
/**
 * 桥接页的界面：只有叠加层（弹框、轻提示、图片查看、选人、选图），页面本身透明
 */
import MediaViewer from '@/media/MediaViewer.vue'
import AppImageSelect from '@/microapp/AppImageSelect.vue'
import AppUserSelect from '@/microapp/AppUserSelect.vue'
import LayerHost from '@/ui/layer/LayerHost.vue'
</script>

<template>
    <LayerHost />
    <MediaViewer />
    <AppUserSelect />
    <AppImageSelect />
</template>
