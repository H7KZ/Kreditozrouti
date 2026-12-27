import { randomUUID } from 'crypto'

interface AuthCode {
	clientId: string
	redirectUri: string
	codeChallenge: string
	expiresAt: number
}

// Codes work once, so they are the only part of a sign-in that has to be remembered. The cap and the end of each code
// keep an anonymous flood of sign-ins from growing the heap.
const codes = new Map<string, AuthCode>()

const CODE_TTL_MS = 60_000
const MAX_CODES = 10_000
const SWEEP_INTERVAL_MS = 60_000

function evictOldest(): void {
	while (codes.size >= MAX_CODES) {
		const oldest = codes.keys().next().value
		if (oldest === undefined) break
		codes.delete(oldest)
	}
}

const sweepTimer = setInterval(() => {
	for (const [code, entry] of codes) if (Date.now() > entry.expiresAt) codes.delete(code)
}, SWEEP_INTERVAL_MS)
// The timer must not keep the process alive.
sweepTimer.unref?.()

export const OAuthStore = {
	createCode(params: Omit<AuthCode, 'expiresAt'>): string {
		evictOldest()
		const code = randomUUID()
		codes.set(code, { ...params, expiresAt: Date.now() + CODE_TTL_MS })
		return code
	},

	consumeCode(code: string): AuthCode | null {
		const entry = codes.get(code)
		codes.delete(code)
		return entry && Date.now() <= entry.expiresAt ? entry : null
	}
}
