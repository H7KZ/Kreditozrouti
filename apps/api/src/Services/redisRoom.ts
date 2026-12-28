import { redis } from '@api/clients'

const CHECK_INTERVAL_MS = 1000

let checkedAt = 0
let usedShare: Promise<number> = Promise.resolve(1)

/**
 * Whether less than this share of the memory of Redis is in use. It never evicts, and when it is full the request limits and the
 * scraping queues stop, so whatever visitors can make it hold asks here first. False when Redis does not answer.
 */
export async function isRedisBelow(share: number): Promise<boolean> {
	if (Date.now() - checkedAt >= CHECK_INTERVAL_MS) {
		checkedAt = Date.now()
		usedShare = redis.info('memory').then(readUsedShare, () => 1)
	}
	return (await usedShare) < share
}

function readUsedShare(info: string): number {
	const used = Number(/^used_memory:(\d+)/m.exec(info)?.[1])
	const max = Number(/^maxmemory:(\d+)/m.exec(info)?.[1])
	return max === 0 ? 0 : used / max
}
