/**
 * 登记签到管理抽屉（应用中心「签到打卡」打开）
 */
import {registerDrawer} from '@/shell/drawers'
import CheckinDrawer from './CheckinDrawer.vue'

registerDrawer('checkin', CheckinDrawer)
