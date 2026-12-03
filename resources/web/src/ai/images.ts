/**
 * AI 助手发送的图片
 * - 压缩：最长边 1568、白底、JPEG 0.8（视觉模型的推荐尺寸，透明图不变黑）
 * - 发送前逐张上传（assistant/upload），返回服务端路径
 */
import {post} from '@/api/client'

export const MAX_IMAGES = 5
const MAX_SIDE = 1568

export function compressImage(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file)
        const image = new Image()
        image.onload = () => {
            URL.revokeObjectURL(url)
            const ratio = Math.min(1, MAX_SIDE / image.width, MAX_SIDE / image.height)
            const width = Math.round(image.width * ratio)
            const height = Math.round(image.height * ratio)
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const context = canvas.getContext('2d')
            if (!context) {
                reject(new Error('canvas unavailable'))
                return
            }
            // eslint-disable-next-line local/no-hardcoded-color -- JPEG 没有透明，透明底铺白，是图片内容不是界面颜色
            context.fillStyle = '#FFFFFF'
            context.fillRect(0, 0, width, height)
            context.drawImage(image, 0, 0, width, height)
            resolve(canvas.toDataURL('image/jpeg', 0.8))
        }
        image.onerror = () => {
            URL.revokeObjectURL(url)
            reject(new Error('image load failed'))
        }
        image.src = url
    })
}

export async function uploadImages(images: readonly string[]): Promise<string[]> {
    const results = await Promise.all(images.map(image64 => post<{path: string}>('assistant/upload', {image64})))
    return results.map(({data}) => data.path)
}
