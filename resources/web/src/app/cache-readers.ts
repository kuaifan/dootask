/**
 * 有本地缓存的领域模块：它们大多只在懒加载的页面分包里用到，登记 onCacheRead 会晚于启动读缓存，
 * 首屏组件（如输入框读草稿）就拿不到缓存。启动读缓存前先把它们加载进来，保证读缓存时都已登记
 * 新增调用 onCacheRead 的模块要加到这里
 */
import '@/api/incremental'
import '@/calendar/preferences'
import '@/dashboard/ai-today'
import '@/dashboard/preferences'
import '@/dialog/drafts'
import '@/dialog/messages'
import '@/dialog/recent-emojis'
import '@/dialog/store'
import '@/dialog/translation'
import '@/file/preferences'
import '@/file/store'
import '@/microapp/store'
import '@/project/columns'
import '@/project/owner-view'
import '@/project/parameters'
import '@/project/store'
import '@/system/functions'
import '@/task/store'
import '@/user/basic'
