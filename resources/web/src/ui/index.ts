/**
 * Doo 组件库：全局注册组件与 v-tooltip（全项目唯一不显式 import 的例外）
 * 对话框、全局提示等函数式 API 仍按需 import：@/ui/dialog、@/ui/toast；表单规则类型从 @/ui/form 引入
 */
import type {App, Component} from 'vue'
import DooAlert from './DooAlert.vue'
import DooAvatar from './DooAvatar.vue'
import DooBack from './DooBack.vue'
import DooBadge from './DooBadge.vue'
import DooButton from './DooButton.vue'
import DooButtonGroup from './DooButtonGroup.vue'
import DooCheckbox from './DooCheckbox.vue'
import DooCheckboxGroup from './DooCheckboxGroup.vue'
import DooCollapse from './DooCollapse.vue'
import DooCollapseItem from './DooCollapseItem.vue'
import DooColorPicker from './DooColorPicker.vue'
import DooColorSwatch from './DooColorSwatch.vue'
import DooDatePicker from './DooDatePicker.vue'
import DooDivider from './DooDivider.vue'
import DooDrawer from './DooDrawer.vue'
import DooDropdown from './DooDropdown.vue'
import DooForm from './DooForm.vue'
import DooFormItem from './DooFormItem.vue'
import DooIcon from './DooIcon.vue'
import DooInput from './DooInput.vue'
import DooInputNumber from './DooInputNumber.vue'
import DooModal from './DooModal.vue'
import DooOption from './DooOption.vue'
import DooOptionGroup from './DooOptionGroup.vue'
import DooPage from './DooPage.vue'
import DooPopover from './DooPopover.vue'
import DooProgress from './DooProgress.vue'
import DooProgressCircle from './DooProgressCircle.vue'
import DooRadio from './DooRadio.vue'
import DooRadioGroup from './DooRadioGroup.vue'
import DooResizeLine from './DooResizeLine.vue'
import DooScrollbar from './DooScrollbar.vue'
import DooSearchButton from './DooSearchButton.vue'
import DooSelect from './DooSelect.vue'
import DooSheet from './DooSheet.vue'
import DooSlider from './DooSlider.vue'
import DooSpin from './DooSpin.vue'
import DooSwitch from './DooSwitch.vue'
import DooTabPane from './DooTabPane.vue'
import DooTable from './DooTable.vue'
import DooTabs from './DooTabs.vue'
import DooTag from './DooTag.vue'
import DooTagInput from './DooTagInput.vue'
import DooTimePicker from './DooTimePicker.vue'
import DooUpload from './DooUpload.vue'
import {vTooltip} from './tooltip'

const components = {
    DooAlert,
    DooAvatar,
    DooBack,
    DooBadge,
    DooButton,
    DooButtonGroup,
    DooCheckbox,
    DooCheckboxGroup,
    DooCollapse,
    DooCollapseItem,
    DooColorPicker,
    DooColorSwatch,
    DooDatePicker,
    DooDivider,
    DooDrawer,
    DooDropdown,
    DooForm,
    DooFormItem,
    DooIcon,
    DooInput,
    DooInputNumber,
    DooModal,
    DooOption,
    DooOptionGroup,
    DooPage,
    DooPopover,
    DooProgress,
    DooProgressCircle,
    DooRadio,
    DooRadioGroup,
    DooResizeLine,
    DooScrollbar,
    DooSearchButton,
    DooSelect,
    DooSheet,
    DooSlider,
    DooSpin,
    DooSwitch,
    DooTabPane,
    DooTable,
    DooTabs,
    DooTag,
    DooTagInput,
    DooTimePicker,
    DooUpload,
}

declare module 'vue' {
    interface GlobalComponents {
        DooAlert: typeof DooAlert
        DooAvatar: typeof DooAvatar
        DooBack: typeof DooBack
        DooBadge: typeof DooBadge
        DooButton: typeof DooButton
        DooButtonGroup: typeof DooButtonGroup
        DooCheckbox: typeof DooCheckbox
        DooCheckboxGroup: typeof DooCheckboxGroup
        DooCollapse: typeof DooCollapse
        DooCollapseItem: typeof DooCollapseItem
        DooColorPicker: typeof DooColorPicker
        DooColorSwatch: typeof DooColorSwatch
        DooDatePicker: typeof DooDatePicker
        DooDivider: typeof DooDivider
        DooDrawer: typeof DooDrawer
        DooDropdown: typeof DooDropdown
        DooForm: typeof DooForm
        DooFormItem: typeof DooFormItem
        DooIcon: typeof DooIcon
        DooInput: typeof DooInput
        DooInputNumber: typeof DooInputNumber
        DooModal: typeof DooModal
        DooOption: typeof DooOption
        DooOptionGroup: typeof DooOptionGroup
        DooPage: typeof DooPage
        DooPopover: typeof DooPopover
        DooProgress: typeof DooProgress
        DooProgressCircle: typeof DooProgressCircle
        DooRadio: typeof DooRadio
        DooRadioGroup: typeof DooRadioGroup
        DooResizeLine: typeof DooResizeLine
        DooScrollbar: typeof DooScrollbar
        DooSearchButton: typeof DooSearchButton
        DooSelect: typeof DooSelect
        DooSheet: typeof DooSheet
        DooSlider: typeof DooSlider
        DooSpin: typeof DooSpin
        DooSwitch: typeof DooSwitch
        DooTabPane: typeof DooTabPane
        DooTable: typeof DooTable
        DooTabs: typeof DooTabs
        DooTag: typeof DooTag
        DooTagInput: typeof DooTagInput
        DooTimePicker: typeof DooTimePicker
        DooUpload: typeof DooUpload
    }
    interface GlobalDirectives {
        vTooltip: typeof vTooltip
    }
}

export const ui = {
    install(app: App) {
        for (const [name, component] of Object.entries(components)) {
            // DooTable 是泛型组件，类型上不是 Component
            app.component(name, component as Component)
        }
        app.directive('tooltip', vTooltip)
    },
}
