import path from 'node:path'
import { defineConfig } from 'vitest/config'

/** Tests on a real MySQL and Redis. Start them with `pnpm test:db`, which brings the servers. */
export default defineConfig({
	test: {
		globals: true,
		environment: 'node',
		include: ['src/Tests/db/**/*.dbtest.ts'],
		setupFiles: ['src/Tests/db/setup.ts'],
		// One Redis for all files, and the servers have the small limits of production.
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 60_000
	},
	resolve: {
		alias: {
			'@api': path.resolve(__dirname, './src')
		}
	}
})
