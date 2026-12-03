/** 登记用户菜单 / 应用中心的抽屉：我的收藏、最近打开 */
import {registerDrawer} from '@/shell/drawers'
import FavoriteManagement from './FavoriteManagement.vue'
import RecentManagement from './RecentManagement.vue'

registerDrawer('favorite', FavoriteManagement)
registerDrawer('recent', RecentManagement)
