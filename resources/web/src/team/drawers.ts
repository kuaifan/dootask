/**
 * 登记团队管理抽屉（用户菜单、应用中心「团队管理」打开）
 */
import {registerDrawer} from '@/shell/drawers'
import TeamManagement from './TeamManagement.vue'

registerDrawer('team', TeamManagement)
