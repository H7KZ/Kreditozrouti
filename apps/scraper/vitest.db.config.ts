import path from 'node:path'
import { defineConfig } from 'vitest/config'

/** Tests on a real Redis. Start them with `pnpm test:db`, which brings the server. */
export default defineConfig({
	test: { environment: 'node', include: ['src/Tests/db/**/*.dbtest.ts'], fileParallelism: false, testTimeout: 30_000 },
	resolve: { alias: { '@scraper': path.resolve(__dirname, './src') } }
})
