import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		globals: true,
		environment: 'node',
		include: ['src/Tests/**/*.test.ts'],
		// A test that imports the whole app waits for its files, which takes seconds on a busy machine.
		testTimeout: 20_000
	},
	resolve: {
		alias: {
			'@scraper': path.resolve(__dirname, './src')
		}
	}
})
