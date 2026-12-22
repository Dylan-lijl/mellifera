import {resolve} from 'path'
import fs from 'fs-extra'
import type {Plugin} from 'vite'

interface SyncOptions {
    src: string
    dest: string
}

/**
 * 自定义同步渲染进程产物的插件
 */
export default function (options?: SyncOptions): Plugin {
    return {
        name: 'copy-render-dist',
        // 强制插件在所有构建阶段都执行，不受 environment 限制
        apply: 'build',
        async closeBundle() {
            // 1. 解析绝对路径：基于配置文件所在目录解析，防止 ../ 找不到北
            const absoluteSrc = resolve(__dirname, options?.src||"../render/dist")
            const absoluteDest = resolve(__dirname, options?.dest||"dist")
            try {
                // 2. 检查源目录是否存在
                if (await fs.pathExists(absoluteSrc)) {
                    // 3. 先清空目标子目录（可选），防止旧文件残留
                    await fs.emptyDir(absoluteDest)
                    // 4. 执行复制
                    await fs.copy(absoluteSrc, absoluteDest)
                    console.log('🚀 [sync-plugin]: 同步成功!')
                } else {
                    console.warn(`\n⚠️ [sync-plugin]: 未找到源目录 ${absoluteSrc}，请确认构建顺序。`)
                }
            } catch (err) {
                console.error('\n❌ [sync-plugin]: 同步过程中出错', err)
            }
        }
    }
}