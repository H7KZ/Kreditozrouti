import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		environment: 'node',
		include: ['src/Tests/**/*.test.ts'],
		// A test that imports the whole app waits for its files, which takes seconds on a busy machine.
		testTimeout: 20_000,
		env: { MYSQL_URI: 'mysql://unused.invalid/unused', MCP_JWT_SECRET: 'secret-of-the-tests', MCP_BASE_URL: 'http://localhost:3000', LOG_LEVEL: 'silent' }
	},
	resolve: {
		alias: { '@mcp': path.resolve(import.meta.dirname, './src') }
	}
})
