import { EventEmitter } from 'node:events'
import { createRedisSubscriber } from '@api/clients'

/** What a finished refresh reports on `course:updated:<id>`. `failed` comes from the scraper, the rest from the API. */
export interface CourseUpdate {
	status: 'done' | 'not_found' | 'deleted' | 'failed'
	courseId: number
	updatedAt?: string
}

const PATTERN = 'course:updated:*'

const updates = new EventEmitter()
updates.setMaxListeners(0)

let subscription: Promise<unknown> | null = null

/** One Redis connection serves every open status stream; a connection each would let visitors exhaust Redis. */
function subscribe(): Promise<unknown> {
	if (subscription) return subscription

	const subscriber = createRedisSubscriber()
	subscriber.on('pmessage', (_pattern: string, channel: string, message: string) => {
		try {
			updates.emit(channel, JSON.parse(message) as CourseUpdate)
		} catch {
			// Not one of ours.
		}
	})
	subscription = subscriber.psubscribe(PATTERN).catch((error: unknown) => {
		subscription = null
		subscriber.disconnect()
		throw error
	})
	return subscription
}

/** Calls back on the next update of the course. Returns a function that stops listening. */
export async function onceCourseUpdated(courseId: number, listener: (update: CourseUpdate) => void): Promise<() => void> {
	const channel = `course:updated:${courseId}`
	updates.once(channel, listener)
	const stop = () => {
		updates.off(channel, listener)
	}

	try {
		await subscribe()
	} catch (error) {
		stop()
		throw error
	}
	return stop
}
