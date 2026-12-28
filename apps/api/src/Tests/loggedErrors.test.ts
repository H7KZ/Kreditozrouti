import type { AddressInfo } from 'node:net'
import { createLogger, serializeError } from '@kreditozrouti/logger'
import express from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const lines = vi.hoisted(() => [] as string[])
vi.mock('@api/logger', async () => {
	const { createLogger } = await import('@kreditozrouti/logger')
	return { logger: createLogger({ service: 'api', env: 'test' }, { write: line => void lines.push(line) }) }
})

/** A Redis that refuses every write the way ioredis reports it: with the command and all it carried. */
const refusal = (message: string, name: string, ...args: string[]) => Object.assign(new Error(message), { name: 'ReplyError', command: { name, args } })
vi.mock('@api/clients', async () => {
	const { redis: storedRedis } = await import('./storedRedis')
	return {
		redis: {
			...storedRedis,
			set: (key: string, value: string) => Promise.reject(refusal("OOM command not allowed when used memory > 'maxmemory'.", 'set', key, value)),
			multi: () => ({ hincrby: vi.fn(), expire: vi.fn(), lpush: vi.fn(), ltrim: vi.fn(), exec: () => Promise.resolve([]) })
		}
	}
})

const PRIVATE = '4SECRET1'

beforeEach(() => void (lines.length = 0))

it('a timetable that Redis refused to store does not end up in the log', async () => {
	const { default: ShareCreateController } = await import('../Controllers/Share/ShareCreateController')
	const { default: ErrorHandler } = await import('../Handlers/ErrorHandler')
	const { default: LoggerMiddleware } = await import('../Middlewares/LoggerMiddleware')
	const server = express().use(LoggerMiddleware, express.json()).post('/share', ShareCreateController).use(ErrorHandler).listen(0)
	const course = { courseId: 1, courseIdent: PRIVATE, courseTitle: PRIVATE, courseTitleCs: PRIVATE, courseTitleEn: PRIVATE }
	const unit = { ...course, unitId: 1, unitType: 'lecture', slotId: 1, timeFrom: 480, timeTo: 570, lecturer: PRIVATE }

	const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/share`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ units: [unit] })
	})
	await vi.waitFor(() => expect(lines).toHaveLength(1))
	server.close()

	expect(response.status).toBe(503)
	expect(lines[0]).not.toContain(PRIVATE)
	expect(JSON.parse(lines[0]).err).toMatchObject({
		type: 'ReplyError',
		command: 'set',
		message: expect.stringMatching(/^OOM /),
		stack: expect.stringContaining('    at ')
	})
})

/** What the log line of an error says, through the logger the services use. */
function logged(err: unknown): { text: string; err: Record<string, unknown> } {
	const written: string[] = []
	createLogger({ service: 'test', env: 'test' }, { write: line => void written.push(line) }).error({ err }, 'failed')
	return { text: written[0], err: (JSON.parse(written[0]) as { err: Record<string, unknown> }).err }
}

describe('errors behind an error', () => {
	const inner = () => refusal(`ERR unknown command 'x', with args beginning with: '${PRIVATE}'`, 'x', PRIVATE)
	const nestings: [string, string, (error: Error) => Error][] = [
		[
			'commands of a failed transaction',
			'previousErrors',
			error => Object.assign(refusal('EXECABORT Transaction discarded', 'exec'), { previousErrors: [error] })
		],
		['a cause', 'cause', error => new Error('Could not store it', { cause: error })],
		['several attempts', 'aggregateErrors', error => new AggregateError([error], 'All failed')]
	]

	it.each(nestings)('%s are logged by the same rule', (_name, field, wrap) => {
		const line = logged(wrap(inner()))

		expect(line.text).not.toContain(PRIVATE)
		const [nested] = [line.err[field]].flat()
		expect(nested).toMatchObject({
			type: 'ReplyError',
			command: 'x',
			message: expect.stringMatching(/^ERR unknown command/),
			stack: expect.stringContaining('    at ')
		})
	})

	it('end, even when an error leads back to itself', () => {
		const error = new Error('again')
		error.cause = error
		expect(logged(error).err).toMatchObject({ message: 'again' })
	})
})

it('fields nobody has thought of stay out, plain facts about the failure stay in', () => {
	const error = Object.assign(new Error('Query failed'), {
		code: 'ER_BAD_FIELD_ERROR',
		errno: 1054,
		sqlState: '42S22',
		syscall: 'read',
		status: 502,
		sql: `select * from insis_courses where ident not in ('${PRIVATE}')`,
		body: PRIVATE,
		config: { data: PRIVATE },
		anythingNew: { deep: [PRIVATE] }
	})
	const line = logged(error)

	expect(line.text).not.toContain(PRIVATE)
	expect(line.err).toMatchObject({
		type: 'Error',
		message: 'Query failed',
		code: 'ER_BAD_FIELD_ERROR',
		errno: 1054,
		sqlState: '42S22',
		syscall: 'read',
		status: 502
	})
	expect(line.err.stack).toContain('loggedErrors.test.ts')
})

it('a fact that is not one, such as a sentence as the code, stays out', () => {
	expect(logged(Object.assign(new Error('x'), { code: `no ${PRIVATE}`, status: { of: PRIVATE } })).text).not.toContain(PRIVATE)
})

describe('messages that repeat what was sent', () => {
	const unreadable = (() => {
		try {
			return JSON.parse(`{"a":"it's", "b":X${PRIVATE}}`) as Error
		} catch (error) {
			return error as Error
		}
	})()
	const messages: [string, Error, RegExp][] = [
		['a duplicate value', new Error(`Duplicate entry '${PRIVATE}' for key 'idx'`), /^Duplicate entry/],
		['a value with a quote inside', new Error(`You have an error in your SQL syntax near 'it's ${PRIVATE}' at line 1`), /SQL syntax near.*at line 1$/],
		['a value on several lines', new Error(`Incorrect value: 'a\n    at ${PRIVATE}\n' for column`), /^Incorrect value/],
		['an unreadable body', unreadable, /is not valid JSON$/],
		['a value after another one', new Error(`Unknown "a" near "${PRIVATE}`), /^Unknown/],
		['a body that breaks off', new Error(`Unexpected end near "${PRIVATE}`), /^Unexpected end near/],
		['an address', new TypeError(`Failed to parse URL from https://example.test/?q=${PRIVATE}`), /^Failed to parse URL from/]
	]

	it.each(messages)('%s: the message and the stack say what happened without it', (_name, error, expected) => {
		const line = logged(error)

		expect(line.text).not.toContain(PRIVATE)
		expect(line.err.message).toMatch(expected)
		expect(line.err.stack).toContain('    at ')
	})

	it("our own and the network's messages stay as they are", () => {
		for (const message of [
			"Can't connect",
			'connect ECONNREFUSED 127.0.0.1:6379',
			'HTTP request failed for course 1 at https://insis.vse.cz/katalog/syllabus.pl'
		])
			expect(logged(new Error(message)).err.message).toBe(message)
	})
})

it.each([PRIVATE, { text: PRIVATE }, [PRIVATE]])('something thrown that is no error is only named (%#)', thrown => {
	expect(JSON.stringify(serializeError(thrown))).not.toContain(PRIVATE)
	expect(serializeError(thrown)).toHaveProperty('type')
})
