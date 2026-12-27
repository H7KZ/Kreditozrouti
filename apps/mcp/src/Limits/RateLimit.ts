/** Counts requests per key in windows of a fixed length, in the memory of this process. */
export class RateLimit {
	private readonly windows = new Map<string, { count: number; endsAt: number }>()

	constructor(
		readonly max: number,
		private readonly windowMs = 60_000
	) {}

	/** Seconds until `cost` more requests are allowed; 0 when they are. Asking does not count them. */
	wait(key: string, cost: number, now = Date.now()): number {
		const window = this.windows.get(key)
		const isRunning = window !== undefined && window.endsAt > now
		if ((isRunning ? window.count : 0) + cost <= this.max) return 0
		return Math.ceil((isRunning ? window.endsAt - now : this.windowMs) / 1000)
	}

	count(key: string, cost: number, now = Date.now()): void {
		const window = this.windows.get(key)
		if (window && window.endsAt > now) {
			window.count += cost
			return
		}
		// Every new window clears the ended ones, so the map holds only the callers of the last minute.
		for (const [other, { endsAt }] of this.windows) if (endsAt <= now) this.windows.delete(other)
		this.windows.set(key, { count: cost, endsAt: now + this.windowMs })
	}
}
