import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export function makeFixtureLoaders(dir: string) {
	return {
		load: (file: string): string => readFileSync(path.join(dir, file), 'utf8'),

		expected: <T>(file: string, actual?: T): T => {
			const filePath = path.join(dir, file)

			if (process.env.FORCE_FIXTURES === '1' && actual !== undefined) {
				writeFileSync(filePath, JSON.stringify(actual, null, 4))
				console.warn(`\n  Regenerated ${file}`)
				return actual
			}
			if (!existsSync(filePath)) throw new Error(`Missing expected fixture ${file}. Create it with \`pnpm test:regen\` and read it.`)
			return JSON.parse(readFileSync(filePath, 'utf8')) as T
		},

		exists: (file: string): boolean => existsSync(path.join(dir, file))
	}
}
