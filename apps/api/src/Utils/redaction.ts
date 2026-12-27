import { isIPv6 } from 'node:net'

const PATH_MAX_LENGTH = 120

/** Links to shared timetables and calendars work for anyone who holds them, so their ids never leave the server. */
const CAPABILITY_PATH = /(\/(?:s|share|ical)\/+)[^/]+/gi
const CAPABILITY_LINK = /(\/(?:s|share|ical)\/)[\w-]+/gi
/** The same without the address before it. An id has 8 characters; shorter words after "s/" are ordinary text. */
const BARE_CAPABILITY_LINK = /(?<![\p{L}\p{N}_/])((?:s|share|ical)\/)[\w-]{8,}/giu

const EMAIL = /[^\s@<>()[\],;:"]+@[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+/gu
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
/** Text that may be an IPv6 address; `isIPv6` decides, because clock times are written with colons too. */
const MAYBE_IPV6 = /(?<![\p{L}\p{N}])[\da-f:.]{3,}(?![\p{L}\p{N}])/giu
/** Three groups of three digits, the same sign between them, and the country code before them. */
const GROUPED_PHONE = /(?<![\p{L}\d])(?:\(?(?:\+|00)\d{1,3}\)?[\s./\p{Pd}]{0,3})?\(?\d{3}\)?([./]|\s?\p{Pd}\s?|\s)\d{3}\1\d{3}(?!\d)/gu
/** Nine or more digits, optionally grouped. Course codes, ids, dates and times are shorter. */
const PHONE = /\+?\d(?:[ -]?\d){8,}/g

function redactIPv6(text: string): string {
	return text.replace(MAYBE_IPV6, candidate => {
		// The end of a sentence, or the colon of "IP:", is not part of the address.
		const address = candidate.replace(/[.:]$/, '').replace(/^:(?!:)/, '')
		return /\d/.test(address) && isIPv6(address) ? candidate.replace(address, '[ip]') : candidate
	})
}

/** Removes the query, the fragment and the ids of shared links from a path. */
export function redactPath(path: string): string {
	const bare = path.split(/[?#]/, 1)[0] ?? ''
	return bare.replace(CAPABILITY_PATH, '$1[id]').slice(0, PATH_MAX_LENGTH) || '/'
}

/** Removes e-mail addresses, phone numbers, IP addresses and the ids of shared links from free text. */
export function redactText(text: string): string {
	return redactIPv6(text.replace(CAPABILITY_LINK, '$1[id]').replace(BARE_CAPABILITY_LINK, '$1[id]').replace(EMAIL, '[e-mail]'))
		.replace(IPV4, '[ip]')
		.replace(GROUPED_PHONE, '[phone]')
		.replace(PHONE, '[phone]')
}
