import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SolverQueue } from '@mcp/Limits/SolverQueue'

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

const taking = (ms: number) => () => {
	vi.setSystemTime(Date.now() + ms)
	return Promise.resolve('found')
}

describe('taking turns', () => {
	it('answers other requests between two searches', async () => {
		const queue = new SolverQueue()
		const order: string[] = []
		const search = (name: string) => queue.run('a', () => Promise.resolve(order.push(name)))
		const both = Promise.all([search('first'), search('second')])
		setImmediate(() => order.push('health check'))
		await both
		expect(order.indexOf('health check')).toBeLessThan(order.indexOf('second'))
	})

	it('stops an address that used up its time, also for searches sent together, and nobody else', async () => {
		const queue = new SolverQueue(5000)
		const answers = await Promise.allSettled(Array.from({ length: 5 }, () => queue.run('a', taking(2000))))
		expect(answers.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected', 'rejected'])
		await expect(queue.run('a', taking(1))).rejects.toThrow(/Wait \d+ seconds/)
		await expect(queue.run('b', taking(1))).resolves.toBe('found')

		vi.setSystemTime(Date.now() + 60_000)
		await expect(queue.run('a', taking(1))).resolves.toBe('found')
	})

	it('leaves places for others when one address asks for a lot at once', async () => {
		const queue = new SolverQueue()
		const greedy = Promise.allSettled(Array.from({ length: 20 }, () => queue.run('a', taking(1))))
		await expect(queue.run('b', taking(1))).resolves.toBe('found')
		const answers = await greedy
		expect(answers.filter(({ status }) => status === 'fulfilled')).toHaveLength(8)
	})

	it('counts a turn that was given up, so that one address does not keep everybody waiting', async () => {
		vi.useRealTimers()
		const queue = new SolverQueue(20, 60)
		await expect(queue.run('a', () => new Promise(() => undefined))).rejects.toThrow('did not answer in time')
		await expect(queue.run('a', () => Promise.resolve('found'))).rejects.toThrow('computing time')
		await expect(queue.run('b', () => Promise.resolve('found'))).resolves.toBe('found')
	})

	it('goes on after a search that never ends', async () => {
		const queue = new SolverQueue(20_000, 30)
		await expect(queue.run('a', () => new Promise(() => undefined))).rejects.toThrow('Try again')
		await expect(queue.run('b', taking(1))).resolves.toBe('found')
	})

	it('does not count the wait for a database that is away as computing time', async () => {
		const queue = new SolverQueue(5000)
		const waitInVain = async () => {
			await taking(30_000)()
			throw new Error('no database')
		}
		await expect(queue.run('a', waitInVain)).rejects.toThrow('no database')
		await expect(queue.run('a', taking(1))).resolves.toBe('found')
	})

	it('goes on after a search that failed and refuses when too many wait', async () => {
		const queue = new SolverQueue()
		await expect(queue.run('a', () => Promise.reject(new Error('no database')))).rejects.toThrow('no database')
		const waiting = Array.from({ length: 20 }, (_, i) => queue.run(`a${i}`, taking(1)))
		await expect(queue.run('b', taking(1))).rejects.toThrow('Try again in a minute')
		await Promise.all(waiting)
		await expect(queue.run('b', taking(1))).resolves.toBe('found')
	})
})
