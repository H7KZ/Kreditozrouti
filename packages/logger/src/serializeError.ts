/** Facts about a failure that libraries put on their errors. Only these are logged, see {@link serializeError}. */
const FACTS = ['code', 'errno', 'syscall', 'status', 'statusCode', 'sqlState'] as const

/** What a fact looks like: a number, or one word such as `ER_DUP_ENTRY`. A sentence could quote somebody. */
const WORD = /^[\w.-]{1,64}$/

/** Where errors hold other errors, by the name they get in the log. */
const NESTED = { cause: 'cause', aggregateErrors: 'errors', previousErrors: 'previousErrors' } as const

const MAX_DEPTH = 5
const MAX_ERRORS_PER_LIST = 10

/**
 * MySQL, Redis and `JSON.parse` repeat in quotes what they could not use. From the first quote to the last, because the value can
 * hold quotes itself, or to the end when it was cut off. An apostrophe inside a word opens nothing.
 */
const QUOTED = /(?<![\p{L}\p{N}_])["'`](?:.*["'`](?![\p{L}\p{N}_])|.*$)/gsu
const URL_QUERY = /(\bhttps?:\/\/[^\s?#]*)[?#]\S*/g

function withoutValues(message: string): string {
	return message.replace(QUOTED, "'...'").replace(URL_QUERY, '$1?...')
}

/** The frames alone: a stack starts with the message, which can span lines that look like frames. */
function framesOf(error: Error): string[] {
	const stack = typeof error.stack === 'string' ? error.stack : ''
	const afterMessage = error.message && stack.includes(error.message) ? stack.slice(stack.indexOf(error.message) + error.message.length) : stack
	return afterMessage.split('\n').filter(line => /^\s+at /.test(line))
}

const isFact = (value: unknown): value is string | number => typeof value === 'number' || (typeof value === 'string' && WORD.test(value))

/**
 * What a log line says about an error: its type, message, stack, a few facts, and the same of the errors behind it.
 *
 * Libraries attach what they were working on, which is what a visitor sent: the query with its values, the refused Redis command with
 * the timetable, the request body. So nothing else is taken over, whatever it is called, and values quoted in a message are cut out.
 */
export function serializeError(err: unknown, depth = 0): Record<string, unknown> {
	if (!(err instanceof Error)) return { type: err === null ? 'null' : typeof err }

	const type = isFact(err.name) && err.name !== 'Error' ? err.name : err.constructor.name
	const message = withoutValues(String(err.message))
	const serialized: Record<string, unknown> = { type, message, stack: [`${type}: ${message}`, ...framesOf(err)].join('\n') }

	const fields = err as unknown as Record<string, unknown>
	for (const fact of FACTS) if (isFact(fields[fact])) serialized[fact] = fields[fact]

	// Of a refused Redis command only its name, which comes from our code. Its stack shows no caller.
	const command = (fields.command as { name?: unknown } | undefined)?.name
	if (isFact(command)) serialized.command = command

	if (depth === MAX_DEPTH) return serialized
	for (const [name, field] of Object.entries(NESTED)) {
		const nested = fields[field]
		if (Array.isArray(nested)) serialized[name] = nested.slice(0, MAX_ERRORS_PER_LIST).map(error => serializeError(error, depth + 1))
		else if (nested !== undefined && nested !== null) serialized[name] = serializeError(nested, depth + 1)
	}
	return serialized
}
