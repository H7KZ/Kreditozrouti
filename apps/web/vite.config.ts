import { fileURLToPath, URL } from 'node:url'
import type { Plugin } from 'vite'
import vueRouter from 'vue-router/vite'
import vueI18n from '@intlify/unplugin-vue-i18n/vite'
import vueTailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import vueIcons from 'unplugin-icons/vite'
import Markdown from 'unplugin-vue-markdown/vite'
import { defineConfig, loadEnv } from 'vite'
import vueDevTools from 'vite-plugin-vue-devtools'

/** Settings that a container may change, read by `utils/settings.ts`. In the image they are placeholders for `docker-entrypoint.sh`. */
const PAGE_SETTINGS = ['VITE_FARO_COLLECTOR_URL', 'VITE_APP_VERSION', 'VITE_APP_ENV', 'VITE_UMAMI_WEBSITE_ID']

function pageSettings(): Plugin {
	return {
		name: 'page-settings',
		transformIndexHtml: () => PAGE_SETTINGS.map(name => ({ tag: 'meta', attrs: { name, content: process.env[name] ?? '' }, injectTo: 'head' as const }))
	}
}

// https://vite.dev/config
export default ({ mode }: { mode: string }) => {
	process.env = { ...process.env, ...loadEnv(mode, process.cwd()) }

	return defineConfig({
		server: {
			port: parseInt(process.env.VITE_WEB_PORT ?? '45173')
		},
		define: {
			APP_VERSION: JSON.stringify(process.env.npm_package_version)
		},
		plugins: [
			vueRouter({ dts: 'src/route-map.d.ts', extensions: ['.vue', '.md'] }), // vueRouter must be before vue !!!
			Markdown({ frontmatter: true, exportFrontmatter: true }),
			vue({ include: [/\.vue$/, /\.md$/] }),
			vueDevTools(),
			vueTailwindcss(),
			vueI18n({
				include: [fileURLToPath(new URL('./src/locales/**', import.meta.url))]
			}),
			vueIcons({
				autoInstall: true
			}),
			pageSettings()
		],
		resolve: {
			alias: {
				'@web': fileURLToPath(new URL('./src', import.meta.url)),
				'@api': fileURLToPath(new URL('../api/src', import.meta.url)),
				'@scraper': fileURLToPath(new URL('../scraper/src', import.meta.url)),
				'@kreditozrouti/core': fileURLToPath(new URL('../../packages/core/src', import.meta.url)),
				'@kreditozrouti/types': fileURLToPath(new URL('../../packages/types/src', import.meta.url))
			}
		}
	})
}
