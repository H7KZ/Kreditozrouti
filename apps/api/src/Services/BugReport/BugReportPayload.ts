import { BUG_REPORT_MAX_LENGTH } from '@kreditozrouti/types'

/** What a bug report may carry. The payload is built from these fields only, so nothing else can slip in. */
export interface BugReportFacts {
	message: string
	path: string
	version: string
}

export interface BugReportPayload {
	/** Discord resolves mentions in plain content only, but an empty list also covers a later change of the layout. */
	allowed_mentions: { parse: [] }
	embeds: [{ title: string; color: number; description: string; fields: { name: string; value: string; inline: boolean }[] }]
}

const PATH_MAX_LENGTH = 120
const EMBED_COLOR = 0xc0392b

/** Links to shared timetables and calendars work for anyone who holds them, so their ids never leave the server. */
const CAPABILITY_LINK = /\/(s|share|ical)\/[\w-]+/g
const EMAIL = /[\w.%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi
/** Nine or more digits, optionally grouped. Course codes, ids and times are shorter. */
const PHONE = /\+?\d(?:[ -]?\d){8,}/g
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g

/** Removes the query, the fragment and share ids from a page path. */
export function redactPath(path: string): string {
	const bare = path.split(/[?#]/, 1)[0] ?? ''
	return bare.replace(CAPABILITY_LINK, '/$1/[id]').slice(0, PATH_MAX_LENGTH) || '/'
}

/** Removes what could identify the sender or open their timetable from the free text. The form asks for none of it. */
export function redactMessage(message: string): string {
	return message
		.replace(CAPABILITY_LINK, '/$1/[id]')
		.replace(EMAIL, '[e-mail]')
		.replace(IPV4, '[ip]')
		.replace(PHONE, '[phone]')
		.replace(/@/g, '@\u200B')
		.replace(/\]\(/g, ']\u200B(')
}

export function buildBugReportPayload(facts: BugReportFacts): BugReportPayload {
	return {
		allowed_mentions: { parse: [] },
		embeds: [
			{
				title: 'Bug report',
				color: EMBED_COLOR,
				description: redactMessage(facts.message.slice(0, BUG_REPORT_MAX_LENGTH)),
				fields: [
					{ name: 'Page', value: `\`${redactPath(facts.path).replaceAll('`', '')}\``, inline: true },
					{ name: 'Version', value: facts.version, inline: true }
				]
			}
		]
	}
}
