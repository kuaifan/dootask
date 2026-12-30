/**
 * 应用中心的个人收藏与排序状态（复用 api/users/appsort 跨端同步）
 * - 应用中心页（ApplicationPage）与微应用胶囊菜单（microapp/app-menu）共用同一份响应式状态
 * - 基础数据加载时自动同步，确保未进过应用中心页时，打开任意微应用的胶囊也能看到准确收藏态
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {onBasicData} from '@/app/basic-data'
import {useUserStore} from '@/user/store'
import {normalizeSorts, toggleFavoriteKey, type CardSorts} from './cards'

export const useAppSortStore = defineStore('appSort', () => {
    const sorts = ref<CardSorts>({favorites: [], base: [], admin: []})
    const loaded = ref(false)
    const saving = ref(false)
    let loadedUserId = 0
    let loading: Promise<void> | null = null
    let saveSeq = 0

    async function load(force = false): Promise<void> {
        const userid = useUserStore().userId
        if (userid <= 0) {
            sorts.value = {favorites: [], base: [], admin: []}
            loaded.value = false
            loadedUserId = 0
            return
        }
        if (loaded.value && loadedUserId === userid && !force) {
            return
        }
        loading ??= get<{sorts?: unknown}>('users/appsort')
            .then(({data}) => {
                if (useUserStore().userId !== userid) {
                    return
                }
                sorts.value = normalizeSorts(data?.sorts)
                loaded.value = true
                loadedUserId = userid
            })
            .catch(() => {
                // 拿不到个人排序时沿用当前状态
            })
            .finally(() => {
                loading = null
            })
        return loading
    }

    async function save(next: CardSorts): Promise<string> {
        const seq = ++saveSeq
        saving.value = true
        try {
            const {data, msg} = await post<{sorts?: unknown}>('users/appsort/save', {sorts: next})
            if (seq === saveSeq) {
                sorts.value = normalizeSorts(data?.sorts ?? next)
                loaded.value = true
                loadedUserId = useUserStore().userId
            }
            return msg || ''
        } finally {
            if (seq === saveSeq) {
                saving.value = false
            }
        }
    }

    function isFavorite(key: string): boolean {
        return sorts.value.favorites.includes(key)
    }

    /** 切换单个应用的收藏状态：乐观更新，接口失败自动回滚；返回变更后的收藏态，失败返回 null */
    async function toggleFavorite(key: string): Promise<boolean | null> {
        if (!loaded.value) {
            await load()
        }
        const prev = sorts.value
        const {next: favorites, favorited} = toggleFavoriteKey(prev.favorites, key)
        const next: CardSorts = {...prev, favorites}
        const seqBefore = saveSeq
        sorts.value = next
        try {
            await save(next)
            return favorited
        } catch (error) {
            if (saveSeq === seqBefore + 1) {
                sorts.value = prev
            }
            alertApiError(error)
            return null
        }
    }

    return {sorts, loaded, saving, load, save, isFavorite, toggleFavorite}
})

onBasicData(() => {
    void useAppSortStore().load(true)
})
