/**
 * 日期格式化 / 解析统一用这里的 dayjs（已装好按格式解析的插件）
 */
import dayjs from 'dayjs'
import customParseFormat from 'dayjs/plugin/customParseFormat'

dayjs.extend(customParseFormat)

export {dayjs}
export type {Dayjs} from 'dayjs'
