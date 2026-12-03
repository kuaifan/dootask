/** 应用中心登记的主框架抽屉：我的机器人、在线会议 */
import {registerDrawer} from '@/shell/drawers'
import BotDrawer from './BotDrawer.vue'
import MeetingDrawer from './MeetingDrawer.vue'

registerDrawer('mybot', BotDrawer)
registerDrawer('meeting', MeetingDrawer)
