<script setup lang="ts">
/**
 * 签到设置（签到管理抽屉头部「签到设置」打开，限管理员）
 * - 基本设置：开关、签到时间与可提前 / 延后的分钟数（两者之和压回到一天减去班次时长以内）、提醒、成员自助修改、签到方式
 * - 勾选的签到方式各有一段配置：人脸、WiFi（安装命令）、定位（地图类型、Key、允许签到位置）、手动
 */
import {computed, ref} from 'vue'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import type {ChoiceValue} from '@/ui/choice'
import {toast} from '@/ui/toast'
import TeamManagement from '@/team/TeamManagement.vue'
import SettingForm from '../SettingForm.vue'
import FormTip from '../system/FormTip.vue'
import SectionTitle from '../system/SectionTitle.vue'
import {CHECKIN_DEFAULTS, type CheckinMode, clampOffset, decodeCommand, MAP_FIELDS, type MapPoint, type MapType, shiftTime, toMapPoint, useAdminSetting} from './admin-setting'
import CheckinMapModal from './CheckinMapModal.vue'

const command = ref('')
const {form, loading, submit, reset} = useAdminSetting('checkin', CHECKIN_DEFAULTS, data => {
    command.value = decodeCommand(data['cmd'])
})
const mapOpen = ref(false)
/** 会员签到设置：签到模式的团队管理（人脸图片、MAC 地址） */
const teamOpen = ref(false)

function hasMode(mode: CheckinMode): boolean {
    return form.value?.modes.includes(mode) ?? false
}

function setModes(value: ChoiceValue[]) {
    if (form.value) {
        form.value.modes = value as CheckinMode[]
    }
}

function setAdvance(value: number | null) {
    if (form.value) {
        form.value.advance = clampOffset(value, form.value.time, form.value.delay)
    }
}

function setDelay(value: number | null) {
    if (form.value) {
        form.value.delay = clampOffset(value, form.value.time, form.value.advance)
    }
}

function setTime(value: string | string[]) {
    if (form.value) {
        form.value.time = Array.isArray(value) ? value : []
    }
}

function shiftText(time: string | undefined, minutes: number | null, direction: -1 | 1): string {
    const result = shiftTime(time, minutes, direction)
    if (!result) {
        return ''
    }
    if (result.day === -1) {
        return $L('(前日) (*)', result.time)
    }
    return result.day === 1 ? $L('(次日) (*)', result.time) : result.time
}

const earliest = computed(() => form.value ? shiftText(form.value.time[0], form.value.advance, -1) : '')
const latest = computed(() => form.value ? shiftText(form.value.time[1], form.value.delay, 1) : '')

/** 当前地图类型的文字与外链 */
const mapInfo = computed(() => {
    switch (form.value?.locat_map_type) {
        case 'amap':
            return {keyLabel: $L('高德地图Key'), guideLabel: $L('获取Key流程'), guide: 'https://lbs.amap.com/api/javascript-api/guide/abc/prepare', missing: $L('请先填写高德地图Key')}
        case 'tencent':
            return {keyLabel: $L('腾讯地图Key'), guideLabel: $L('获取Key流程'), guide: 'https://lbs.qq.com/dev/console/application/mine', missing: $L('请先填写腾讯地图Key')}
        default:
            return {keyLabel: $L('百度地图AK'), guideLabel: $L('获取AK流程'), guide: 'https://lbs.baidu.com/faq/search?id=299&title=677', missing: $L('请先填写百度地图AK')}
    }
})

const mapKey = computed({
    get: () => form.value ? form.value[MAP_FIELDS[form.value.locat_map_type].key] : '',
    set: value => {
        if (form.value) {
            form.value[MAP_FIELDS[form.value.locat_map_type].key] = value
        }
    },
})

const mapPoint = computed<MapPoint>(() => toMapPoint(form.value?.[MAP_FIELDS[form.value.locat_map_type].point]))

function openMap() {
    if (!mapKey.value.trim()) {
        toast.error(mapInfo.value.missing)
        return
    }
    mapOpen.value = true
}

function onMapSelect(point: MapPoint) {
    if (form.value) {
        form.value[MAP_FIELDS[form.value.locat_map_type].point] = point
    }
}

const MAP_TYPES: MapType[] = ['baidu', 'amap', 'tencent']

function mapLabel(type: MapType): string {
    switch (type) {
        case 'amap': return $L('高德地图')
        case 'tencent': return $L('腾讯地图')
        default: return $L('百度地图')
    }
}

function selectCommand(event: FocusEvent) {
    const target = event.target as HTMLTextAreaElement
    requestAnimationFrame(() => target.select())
}
</script>

<template>
    <SettingForm class="h-full" drawer :loading="loading" :disabled="!form" @submit="submit" @reset="reset">
        <div v-if="!form" class="flex justify-center py-16"><DooSpin /></div>
        <div v-else>
            <DooForm :model="form">
                <DooFormItem :label="$L('功能开启')">
                    <div class="w-full">
                        <DooRadioGroup v-model="form.open">
                            <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                            <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                        </DooRadioGroup>
                        <div class="mt-1.5 flex flex-wrap items-center gap-x-6 gap-y-2">
                            <button type="button" class="cursor-pointer text-[13px] text-link hover:underline" @click="teamOpen = true">
                                {{ $L('会员签到设置') }}
                            </button>
                            <button type="button" class="cursor-pointer text-[13px] text-link hover:underline" @click="runCommand('export.checkin')">
                                {{ $L('导出签到数据') }}
                            </button>
                        </div>
                    </div>
                </DooFormItem>
                <template v-if="form.open === 'open'">
                    <DooFormItem :label="$L('签到时间')">
                        <DooTimePicker :model-value="form.time" type="timerange" :placeholder="$L('请选择签到时间')" @update:model-value="setTime" />
                    </DooFormItem>
                    <DooFormItem :label="$L('最早可提前')">
                        <div class="w-full">
                            <DooInputNumber :model-value="form.advance" class="w-40" :min="0" :precision="0" @update:model-value="setAdvance">
                                <template #append>{{ $L('分钟') }}</template>
                            </DooInputNumber>
                            <FormTip v-if="earliest">{{ earliest }}</FormTip>
                        </div>
                    </DooFormItem>
                    <DooFormItem :label="$L('最晚可延后')">
                        <div class="w-full">
                            <DooInputNumber :model-value="form.delay" class="w-40" :min="0" :precision="0" @update:model-value="setDelay">
                                <template #append>{{ $L('分钟') }}</template>
                            </DooInputNumber>
                            <FormTip v-if="latest">{{ latest }}</FormTip>
                        </div>
                    </DooFormItem>
                    <DooFormItem :label="$L('签到打卡提醒')">
                        <div class="w-full">
                            <DooInputNumber v-model="form.remindin" class="w-40" :min="0" :precision="0">
                                <template #append>{{ $L('分钟') }}</template>
                            </DooInputNumber>
                            <FormTip>{{ $L('签到前后时间收到消息通知') }}</FormTip>
                        </div>
                    </DooFormItem>
                    <DooFormItem :label="$L('签到缺卡提醒')">
                        <div class="w-full">
                            <DooInputNumber v-model="form.remindexceed" class="w-40" :min="0" :precision="0">
                                <template #append>{{ $L('分钟') }}</template>
                            </DooInputNumber>
                            <FormTip>{{ $L('签到提醒对象：3天内有签到的成员（法定工作日）') }}</FormTip>
                        </div>
                    </DooFormItem>
                    <DooFormItem :label="$L('允许修改')">
                        <div class="w-full">
                            <DooRadioGroup v-model="form.face_upload">
                                <DooRadio value="open">{{ $L('允许') }}</DooRadio>
                                <DooRadio value="close">{{ $L('禁止') }}</DooRadio>
                            </DooRadioGroup>
                            <FormTip>{{ $L('允许成员自己上传人脸图片') }}</FormTip>
                            <DooRadioGroup v-model="form.edit" class="mt-3">
                                <DooRadio value="open">{{ $L('允许') }}</DooRadio>
                                <DooRadio value="close">{{ $L('禁止') }}</DooRadio>
                            </DooRadioGroup>
                            <FormTip>{{ $L('允许成员自己修改MAC地址') }} ({{ $L('WiFi签到') }})</FormTip>
                        </div>
                    </DooFormItem>
                    <DooFormItem :label="$L('签到方式')">
                        <div class="w-full">
                            <DooCheckboxGroup :model-value="form.modes" @update:model-value="setModes">
                                <DooCheckbox value="face">{{ $L('人脸签到') }}</DooCheckbox>
                                <DooCheckbox value="auto">{{ $L('WiFi签到') }}</DooCheckbox>
                                <DooCheckbox value="locat">{{ $L('定位签到') }}</DooCheckbox>
                                <DooCheckbox value="manual">{{ $L('手动签到') }}</DooCheckbox>
                            </DooCheckboxGroup>
                            <FormTip v-if="hasMode('face')">{{ $L('人脸签到') }}: {{ $L('通过人脸识别机签到') }}</FormTip>
                            <FormTip v-if="hasMode('auto')">{{ $L('WiFi签到') }}: {{ $L('详情看下文安装说明') }}</FormTip>
                            <FormTip v-if="hasMode('locat')">{{ $L('定位签到') }}: {{ $L('通过在签到打卡机器人发送位置签到') }} ({{ $L('仅支持移动端App') }})</FormTip>
                            <FormTip v-if="hasMode('manual')">{{ $L('手动签到') }}: {{ $L('通过在签到打卡机器人发送指令签到') }}</FormTip>
                        </div>
                    </DooFormItem>
                </template>
            </DooForm>

            <template v-if="form.open === 'open'">
                <template v-if="hasMode('face')">
                    <SectionTitle>{{ $L('人脸签到') }}</SectionTitle>
                    <DooForm :model="form">
                        <DooFormItem :label="$L('签到备注')">
                            <DooInput v-model="form.face_remark" :maxlength="30" />
                        </DooFormItem>
                        <DooFormItem :label="$L('重复打卡提醒')">
                            <DooRadioGroup v-model="form.face_retip">
                                <DooRadio value="open">{{ $L('开启') }}</DooRadio>
                                <DooRadio value="close">{{ $L('关闭') }}</DooRadio>
                            </DooRadioGroup>
                        </DooFormItem>
                    </DooForm>
                </template>

                <template v-if="hasMode('auto')">
                    <SectionTitle>{{ $L('WiFi签到') }}</SectionTitle>
                    <DooForm :model="form">
                        <DooFormItem :label="$L('安装说明')">
                            <div class="w-full text-[14px] leading-relaxed text-text">
                                <ol class="list-decimal pl-5">
                                    <li>{{ $L('WiFi签到延迟时长为±1分钟。') }}</li>
                                    <li>{{ $L('设备连接上指定路由器（WiFi）后自动签到。') }}</li>
                                    <li>{{ $L('仅支持Openwrt系统的路由器。') }}</li>
                                    <li>{{ $L('关闭签到功能再开启需要重新安装。') }}</li>
                                    <li>{{ $L('进入路由器终端执行以下命令即可完成安装') }}:</li>
                                </ol>
                                <DooInput :model-value="command" class="mt-2" type="textarea" readonly :autosize="{minRows: 2, maxRows: 6}" @focus="selectCommand" />
                            </div>
                        </DooFormItem>
                    </DooForm>
                </template>

                <template v-if="hasMode('locat')">
                    <SectionTitle>{{ $L('定位签到') }}</SectionTitle>
                    <DooForm :model="form">
                        <DooFormItem :label="$L('签到备注')">
                            <DooInput v-model="form.locat_remark" :maxlength="30" />
                        </DooFormItem>
                        <DooFormItem :label="$L('地图类型')">
                            <div class="w-full">
                                <DooRadioGroup v-model="form.locat_map_type">
                                    <DooRadio v-for="type in MAP_TYPES" :key="type" :value="type">{{ mapLabel(type) }}</DooRadio>
                                </DooRadioGroup>
                                <FormTip>{{ $L('仅支持移动端App') }}</FormTip>
                            </div>
                        </DooFormItem>
                        <DooFormItem :label="mapInfo.keyLabel">
                            <div class="w-full">
                                <DooInput v-model="mapKey" :maxlength="100" />
                                <FormTip>
                                    {{ mapInfo.guideLabel }}:
                                    <a class="break-all text-link hover:underline" :href="mapInfo.guide" target="_blank" rel="noopener">{{ mapInfo.guide }}</a>
                                </FormTip>
                            </div>
                        </DooFormItem>
                        <DooFormItem :label="$L('允许签到位置')">
                            <div class="w-full text-[14px]">
                                <template v-if="mapPoint.lng">
                                    <button type="button" class="cursor-pointer text-left text-link hover:underline" @click="openMap">
                                        {{ $L('经度：(*)，纬度：(*)，半径：(*)米', mapPoint.lng, mapPoint.lat ?? '-', mapPoint.radius) }}
                                    </button>
                                    <FormTip>{{ $L('点击修改允许签到位置') }}</FormTip>
                                </template>
                                <button v-else type="button" class="cursor-pointer text-link hover:underline" @click="openMap">{{ $L('点击设置') }}</button>
                            </div>
                        </DooFormItem>
                    </DooForm>
                    <CheckinMapModal v-model:open="mapOpen" :type="form.locat_map_type" :map-key="mapKey" :point="mapPoint" @select="onMapSelect" />
                </template>

                <template v-if="hasMode('manual')">
                    <SectionTitle>{{ $L('手动签到') }}</SectionTitle>
                    <DooForm :model="form">
                        <DooFormItem :label="$L('签到备注')">
                            <DooInput v-model="form.manual_remark" :maxlength="30" />
                        </DooFormItem>
                    </DooForm>
                </template>
            </template>
        </div>
        <DooDrawer v-model:open="teamOpen" :size="1380">
            <TeamManagement checkin-mode />
        </DooDrawer>
    </SettingForm>
</template>
