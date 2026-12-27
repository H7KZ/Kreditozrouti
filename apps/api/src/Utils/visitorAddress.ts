import { isIPv6 } from 'node:net'

/** The eight groups of an IPv6 address, with `::` written out. */
function expandIPv6(address: string): string[] {
	const [head, tail] = address.split('::')
	const before = head ? head.split(':') : []
	if (tail === undefined) return before
	const after = tail ? tail.split(':') : []
	return [...before, ...Array<string>(8 - before.length - after.length).fill('0'), ...after]
}

function network(address: string, groups: number): string {
	const prefix = expandIPv6(address.toLowerCase())
		.slice(0, groups)
		.map(group => group.replace(/^0+(?=.)/, ''))
	return `${prefix.join(':')}::/${groups * 16}`
}

/** An IPv4 address that arrived over an IPv6 socket. */
const unmap = (address: string) => /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address

/**
 * Who a limit counts: an IPv4 address, or the /64 network of an IPv6 one. A single connection gets a whole /64 and changes
 * addresses inside it at will.
 */
export function visitorKey(ip: string | undefined): string {
	const address = unmap(ip ?? 'unknown')
	return isIPv6(address) ? network(address, 4) : address
}

/** Enough of an address to tell one noisy network from many visitors, too little to point at a person. For logs. */
export function coarseNetwork(ip: string | undefined): string | undefined {
	if (!ip) return undefined
	const address = unmap(ip)
	return isIPv6(address) ? network(address, 3) : address.replace(/\.\d+$/, '.0/24')
}
