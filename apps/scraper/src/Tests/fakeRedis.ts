interface Entry {
	value: string
	expiresAt: number
}

/**
 * The few Redis commands the scraper uses, in memory and on the clock of `Date`, so a test can let hours pass. One
 * instance stands for the Redis all replicas share. The token bucket script always grants; `tokens` counts how often.
 * The script itself runs in `db/rateLimit.dbtest.ts`.
 */
export class FakeRedis {
	tokens = 0
	/** Makes every command fail, like a Redis that refuses writes. */
	broken = false
	/** After so many more commands every one fails, like for a process that ends in the middle. */
	commandsLeft = Infinity
	private readonly entries = new Map<string, Entry>()

	defineCommand(name: string): void {
		Object.assign(this, { [name]: () => this.run(() => this.takeToken()) })
	}

	/** Overwritten by tests that need a wait or a pause in the middle of one. */
	takeToken(): number {
		this.tokens++
		return 0
	}

	pttl = (key: string) => this.run(() => this.ttl(key))
	exists = (key: string) => this.run(() => (this.find(key) ? 1 : 0))
	get = (key: string) => this.run(() => this.find(key)?.value ?? null)
	del = (...keys: string[]) => this.run(() => keys.filter(key => this.entries.delete(key)).length)

	set = (key: string, value: string, _px: 'PX', ms: number, mode?: 'NX') =>
		this.run(() => {
			if (mode === 'NX' && this.find(key)) return null
			this.entries.set(key, { value, expiresAt: Date.now() + ms })
			return 'OK'
		})

	sadd = (key: string, member: string) =>
		this.run(() => {
			const entry = this.find(key) ?? { value: '[]', expiresAt: Infinity }
			const members = new Set(JSON.parse(entry.value) as string[])
			const added = members.has(member) ? 0 : 1
			entry.value = JSON.stringify([...members.add(member)])
			this.entries.set(key, entry)
			return added
		})

	scard = (key: string) => this.run(() => (JSON.parse(this.find(key)?.value ?? '[]') as string[]).length)

	pexpire = (key: string, ms: number) =>
		this.run(() => {
			const entry = this.find(key)
			if (entry) entry.expiresAt = Date.now() + ms
			return entry ? 1 : 0
		})

	clear(): void {
		this.entries.clear()
		this.tokens = 0
		this.broken = false
		this.commandsLeft = Infinity
	}

	/** Keys that would stay for ever. */
	endless = () => [...this.entries].filter(([, entry]) => entry.expiresAt === Infinity).map(([key]) => key)

	private ttl(key: string): number {
		const entry = this.find(key)
		if (!entry) return -2
		return entry.expiresAt === Infinity ? -1 : entry.expiresAt - Date.now()
	}

	private find(key: string): Entry | undefined {
		const entry = this.entries.get(key)
		if (entry && entry.expiresAt <= Date.now()) {
			this.entries.delete(key)
			return undefined
		}
		return entry
	}

	private run<T>(command: () => T): Promise<T> {
		return this.broken || this.commandsLeft-- <= 0 ? Promise.reject(new Error('OOM command not allowed')) : Promise.resolve().then(command)
	}
}
