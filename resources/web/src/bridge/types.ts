/** 桥接页保存的凭证（按应用页面的 origin 分开存） */
export interface BridgeRecord {
    appid: string
    /** 打开的入口 key */
    key: string
    /** 打开时主程序的主题和语言 */
    theme: string
    language: string
    /** 交给应用的应用令牌 */
    token: string
    /** 应用令牌过期时间（毫秒时间戳） */
    expiredAt: number
    /** 桥接页自己用的桥接令牌（续应用令牌、选人、转发命令） */
    bridgeToken: string
}

/** 启动模块和引导模块之间的联系 */
export interface BridgeLink {
    record: BridgeRecord
    /** 发给应用页面（自动带协议版本） */
    post: (message: Record<string, unknown>) => void
    save: (record: BridgeRecord) => void
    clear: () => void
}
