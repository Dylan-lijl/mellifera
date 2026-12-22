import {defineConfig} from 'electron-vite'
import {resolve} from 'path'
import {loadEnv} from "vite";
import copyDist from './copy_render_dist';
import babel from '@rolldown/plugin-babel'

const alias = {
    '@': resolve(__dirname, 'src'),
}

const outDir = resolve(__dirname, 'dist-electron')
export default defineConfig(({mode}) => {
    const env = loadEnv(mode, process.cwd(), '')
    Object.assign(process.env, env)
    return {
        main: {
            define: {
                'process.env.PRODUCT_NAME': JSON.stringify(env.PRODUCT_NAME)
            },
            plugins: [
                copyDist(),
                babel({plugins: [['@babel/plugin-proposal-decorators', {version: '2023-11'}]]})
            ],
            electron: {
                path: 'desktop/node_modules/electron'
            },
            build: {
                externalizeDeps: true,
                outDir,
                emptyOutDir: true,
                sourcemap: true,
                rolldownOptions: {
                    input: resolve(__dirname, 'src/main.ts'),
                    output: {
                        entryFileNames: 'main.js',
                    }
                }
            },
            resolve: {alias}
        },
        preload: {
            build: {
                externalizeDeps: false,
                outDir,
                emptyOutDir: false,
                rolldownOptions: {
                    input: resolve(__dirname, 'src/preload.ts'),
                    output: {
                        format: 'cjs',
                        entryFileNames: 'preload.js'
                    },
                },
            },
            resolve: {alias}
        },
    }
})