<script setup lang="ts">
/**
 * 签到管理内容（签到抽屉、设置里的 checkin 子页共用）
 * - 最近 5 天签到记录；「查看更多签到数据」打开签到月历，月历拿到本月数据时顺便刷新最近记录
 * - 「打开签到机器人」：按 check-in@bot.system 搜机器人并打开会话，找不到时提示「机器人暂未开启」
 * - 签到设置：人脸签到（一张 512×512 裁剪的图片）、WiFi 签到（设备 MAC + 备注，清空 MAC 删行，至少留一行）
 * - 提交只保留格式正确的 MAC，带当前标签；重置恢复到上次读取的设备列表
 */
import {onMounted, ref} from 'vue'
import {CircleCheck, CircleX, Plus} from 'lucide-vue-next'
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {openDialogUser} from '@/dialog/open'
import {imageOf} from '@/dialog/manage/profile'
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import ImageUpload from '@/upload/ImageUpload.vue'
import type {ImageValue} from '@/upload/image'
import CheckinCalendar from './CheckinCalendar.vue'
import {loadCheckinList} from './checkin-list'
import {cleanDevices, latelyDays, sectionLines, type CheckinDay, type CheckinDevice} from './rules'

type CheckinTab = 'face' | 'mac'

interface CheckinSetting {
    list: CheckinDevice[]
    faceimg: string
}

const lately = ref<CheckinDay[]>([])
const latelyLoading = ref(false)
const calendarOpen = ref(false)
const botLoading = ref(false)

const tab = ref<CheckinTab>('face')
const devices = ref<CheckinDevice[]>([])
const faceImages = ref<ImageValue[]>([])
const saved = ref<CheckinDevice[]>([])
const loading = ref(0)

function emptyDevice(): CheckinDevice {
    return {mac: '', remark: ''}
}

function applySetting({list, faceimg}: CheckinSetting) {
    saved.value = list.length > 0 ? list.map(item => ({...item})) : [emptyDevice()]
    devices.value = saved.value.map(item => ({...item}))
    faceImages.value = imageOf(faceimg)
}

function showLately(list: CheckinDay[]) {
    lately.value = latelyDays(list, serverNow())
}

async function loadLately() {
    latelyLoading.value = true
    try {
        showLately(await loadCheckinList(serverNow().format('YYYY-MM')))
    } catch (error) {
        console.warn('[checkin]', error)
    } finally {
        latelyLoading.value = false
    }
}

async function loadSetting() {
    loading.value++
    try {
        const {data} = await get<CheckinSetting>('users/checkin/get')
        applySetting(data)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

onMounted(() => {
    void loadSetting()
    void loadLately()
})

async function openBot() {
    if (botLoading.value) {
        return
    }
    botLoading.value = true
    try {
        const {data} = await get<{userid: number}[]>('users/search', {keys: {key: 'check-in@bot.system', bot: 1}})
        if (!data[0]) {
            void dialog.error($L('机器人暂未开启'))
            return
        }
        await openDialogUser(data[0].userid)
    } catch (error) {
        alertApiError(error)
    } finally {
        botLoading.value = false
    }
}

function removeDevice(index: number) {
    devices.value.splice(index, 1)
    if (devices.value.length === 0) {
        devices.value.push(emptyDevice())
    }
}

async function submit() {
    loading.value++
    try {
        const {data, msg} = await post<CheckinSetting>('users/checkin/save', {
            type: tab.value,
            list: cleanDevices(devices.value),
            faceimg: faceImages.value[0]?.url ?? '',
        })
        applySetting(data)
        toast.success(msg)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

function reset() {
    devices.value = saved.value.map(item => ({...item}))
}
</script>

<template>
    <div>
        <DooDivider class="mt-0">{{ $L('签到记录') }}</DooDivider>
        <div v-if="latelyLoading && lately.length === 0" class="mb-3"><DooSpin /></div>
        <ul v-else class="mb-3">
            <li
                v-for="(day, index) in lately"
                :key="day.date"
                class="relative pb-3 pl-6"
                :class="index < lately.length - 1 && 'before:absolute before:top-5 before:bottom-0.5 before:left-[7px] before:border-l before:border-separator'"
            >
                <DooIcon
                    :icon="day.section.length > 0 ? CircleCheck : CircleX"
                    class="absolute top-0.5 left-0 text-[16px]"
                    :class="day.section.length > 0 ? 'text-info' : 'text-warning'"
                />
                <p class="leading-5 text-text">{{ day.date }}</p>
                <p v-if="day.section.length > 0" class="mt-1 leading-5 text-text-3">
                    <template v-for="(line, i) in sectionLines(day)" :key="i"><br v-if="i > 0">{{ line }}</template>
                </p>
                <p v-else class="mt-1 leading-5 text-text-3">{{ $L('未签到') }}</p>
            </li>
        </ul>
        <div class="flex flex-col items-start gap-1">
            <button type="button" class="text-info hover:underline" @click="calendarOpen = true">{{ $L('查看更多签到数据') }}</button>
            <button type="button" class="flex items-center gap-2 text-info hover:underline" @click="openBot">
                {{ $L('打开签到机器人') }}
                <DooSpin v-if="botLoading" class="*:text-[14px]" />
            </button>
        </div>

        <DooDivider>{{ $L('签到设置') }}</DooDivider>
        <DooTabs v-model="tab">
            <DooTabPane name="face" :label="$L('人脸签到')">
                <div class="mb-2 text-text-2">{{ $L('人脸图片') }}</div>
                <ImageUpload v-model="faceImages" :width="512" :height="512" whcut="cover" />
                <div class="py-[5px] leading-[22px] text-text-3">{{ $L('建议尺寸：(*)', '500x500') }}</div>
            </DooTabPane>
            <DooTabPane name="mac" :label="$L('WiFi签到')">
                <DooAlert type="success" class="mb-3">{{ $L('设备连接上指定路由器（WiFi）后自动签到。') }}</DooAlert>
                <div class="mb-2 grid grid-cols-2 gap-3 text-text-2">
                    <div>{{ $L('设备MAC地址') }}</div>
                    <div>{{ $L('备注') }}</div>
                </div>
                <div v-for="(device, index) in devices" :key="index" class="mb-3 grid grid-cols-2 gap-3">
                    <DooInput v-model="device.mac" :maxlength="20" :placeholder="$L('请输入设备MAC地址')" clearable @clear="removeDevice(index)" />
                    <DooInput v-model="device.remark" :maxlength="100" :placeholder="$L('备注')" />
                </div>
                <DooButton :icon="Plus" @click="devices.push(emptyDevice())">{{ $L('添加设备') }}</DooButton>
            </DooTabPane>
        </DooTabs>
        <div class="mt-6 flex items-center gap-3 *:min-w-[94px]">
            <DooButton type="primary" :loading="loading > 0" @click="submit">{{ $L('提交') }}</DooButton>
            <DooButton :loading="loading > 0" @click="reset">{{ $L('重置') }}</DooButton>
        </div>

        <DooModal v-model:open="calendarOpen" :title="$L('签到数据')">
            <CheckinCalendar v-if="calendarOpen" class="mb-6" @current="showLately" />
        </DooModal>
    </div>
</template>
