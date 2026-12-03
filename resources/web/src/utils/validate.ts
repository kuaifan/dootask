/**
 * 常用格式校验（规则与旧版一致，服务端按同样的规则校验）
 */

export function isEmail(value: string): boolean {
    return /^([0-9a-zA-Z]([-.\w]*[0-9a-zA-Z])*@([0-9a-zA-Z][-\w]*\.)+[a-zA-Z]*)$/i.test(value)
}
