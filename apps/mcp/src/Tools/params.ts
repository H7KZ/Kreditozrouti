import { z } from 'zod'
import { timeToMinutes } from '@kreditozrouti/core/domain'

const HELP = 'Write the time as HH:MM, for example 09:15.'

/** Time of day as people write it, in minutes from midnight for the services. */
export const clock = z
	.string()
	.regex(/^(?:[01]?\d|2[0-3]):[0-5]\d$/, HELP)
	.transform(text => timeToMinutes(text)!)

/** End of a window; midnight is the end of the day here. */
export const clockEnd = z
	.string()
	.regex(/^(?:(?:[01]?\d|2[0-3]):[0-5]\d|24:00)$/, HELP)
	.transform(text => timeToMinutes(text)! || 24 * 60)
