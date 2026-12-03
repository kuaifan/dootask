/**
 * 登记项目相关的主框架抽屉：所有项目、已归档的项目
 */
import {registerDrawer} from '@/shell/drawers'
import AllProjects from './AllProjects.vue'
import ArchivedProjects from './ArchivedProjects.vue'

registerDrawer('allProject', AllProjects)
registerDrawer('archived', ArchivedProjects)
