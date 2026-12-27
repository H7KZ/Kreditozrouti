import { BUG_REPORT_MAX_LENGTH } from '@kreditozrouti/types'
import { redactPath, redactText } from '@api/Utils/redaction'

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

const EMBED_COLOR = 0xc0392b

/** Removes what could identify the sender or open their timetable from the free text. The form asks for none of it. */
export function redactMessage(message: string): string {
	return redactText(message).replace(/@/g, '@\u200B').replace(/\]\(/g, ']\u200B(')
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
