/** More than any real chain of proxies; a larger number is a typing error. */
const MAX_PROXY_HOPS = 5

/**
 * How many entries at the end of `X-Forwarded-For` our own proxies wrote. The entry before them is the visitor, and limits count it.
 * Too few and all visitors of one proxy share a limit; too many and a visitor can choose what is counted. A broken value stops the
 * start, because either mistake stays invisible until somebody is locked out.
 *
 * @param setting - Name of the environment variable, for the error.
 */
export function parseProxyHops(setting: string, value: string | undefined, fallback: number): number {
	if (!value) return fallback
	const hops = Number(value)
	if (!/^\d+$/.test(value) || hops > MAX_PROXY_HOPS) throw new Error(`${setting} must be a whole number from 0 to ${MAX_PROXY_HOPS}`)
	return hops
}
