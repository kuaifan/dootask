<script setup lang="ts">
import {computed, ref} from 'vue'
import {useRoute} from 'vue-router'
import LabNavbar from './LabNavbar.vue'

const route = useRoute()
const id = computed(() => Number(route.params.id))
const note = ref('')
const mountedAt = new Date().toLocaleTimeString()
</script>

<template>
    <div class="flex h-full flex-col">
        <LabNavbar :title="`Detail ${id}`" back />
        <div class="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-text">
            <p>Mounted at {{ mountedAt }} · path {{ route.fullPath }}</p>
            <input v-model="note" class="w-full rounded-block border px-3 py-2" placeholder="Type here, go deeper, come back: text should stay">
            <div class="flex gap-2">
                <RouterLink :to="`/lab/stack/${id + 1}`" class="rounded-block bg-primary px-3 py-2 text-on-accent">Deeper → {{ id + 1 }}</RouterLink>
                <RouterLink to="/lab/chat" class="rounded-block bg-fill px-3 py-2">Chat lab</RouterLink>
            </div>
            <p class="text-text-2">Horizontal scroller (swipe inside must not trigger back unless started at the left edge):</p>
            <div class="flex gap-2 overflow-x-auto">
                <div v-for="n in 20" :key="n" class="flex h-20 w-28 shrink-0 items-center justify-center rounded-block bg-fill">{{ n }}</div>
            </div>
            <p v-for="n in 30" :key="n" class="text-text-2">Filler line {{ n }}</p>
        </div>
    </div>
</template>
