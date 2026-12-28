/** Redis as the stored timetables use it: values, the counters of the limits and the memory in use. */
export const stored = new Map<string, string>()
export const memory = { used: 1, max: 100 }

const counters = new Map<string, number>()

export function emptyRedis(): void {
	stored.clear()
	counters.clear()
	memory.used = 1
}

export const redis = {
	status: 'ready',
	defineCommand: () => undefined,
	rlflxIncr: ([key, points, seconds]: string[]) => {
		counters.set(key, (counters.get(key) ?? 0) + Number(points))
		return Promise.resolve([counters.get(key), Number(seconds) * 1000 - 500])
	},
	info: () => Promise.resolve(`used_memory:${memory.used}\r\nmaxmemory:${memory.max}\r\n`),
	set: (key: string, value: string) => void stored.set(key, value),
	get: (key: string) => stored.get(key) ?? null,
	expire: () => undefined
}
