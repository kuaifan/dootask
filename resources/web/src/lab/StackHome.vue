<script setup lang="ts">
import {useRoute, useRouter} from 'vue-router'
import LabNavbar from './LabNavbar.vue'

const route = useRoute()
const router = useRouter()
const tabs = ['A', 'B', 'C']
</script>

<template>
    <div class="flex h-full flex-col">
        <LabNavbar title="Stack lab">
            <RouterLink to="/lab/chat" class="rounded-block bg-primary px-3 py-1.5 text-on-accent">Chat lab</RouterLink>
        </LabNavbar>
        <div class="flex gap-2 border-b border-separator p-2">
            <button
                v-for="tab in tabs"
                :key="tab"
                class="flex-1 rounded-block py-1.5"
                :class="(route.query.tab ?? 'A') === tab ? 'bg-primary-soft text-primary-text' : 'bg-fill text-text-2'"
                @click="router.replace({query: {tab}})"
            >
                Tab {{ tab }} (replace)
            </button>
        </div>
        <ul class="flex-1 overflow-y-auto overscroll-contain">
            <li v-for="n in 60" :key="n">
                <RouterLink :to="`/lab/stack/${n}`" class="block border-b border-separator px-4 py-3 text-text active:bg-fill-pressed">
                    Row {{ n }} · tab {{ route.query.tab ?? 'A' }}
                </RouterLink>
            </li>
        </ul>
    </div>
</template>
