import type { Request, Response } from 'express'

const TEXTS = {
	cs: {
		expired: 'Připojení vypršelo. Odeber Kreditožrouty ze svého asistenta a přidej je znovu.',
		incomplete: 'Tenhle odkaz na přihlášení není úplný. Spusť připojení znovu ze svého asistenta.'
	},
	en: {
		expired: 'The connection has expired. Remove Kreditožrouti from your assistant and add it again.',
		incomplete: 'This sign-in link is not complete. Start the connection again from your assistant.'
	}
} as const

/** Language of a person who came with a browser: Czech and Slovak readers get Czech, everybody else English. */
export function pageLanguage(req: Request): 'cs' | 'en' {
	return /^(?:cs|sk)\b/i.test(req.get('accept-language') ?? '') ? 'cs' : 'en'
}

export function isBrowser(req: Request): boolean {
	return req.get('accept')?.includes('text/html') ?? false
}

/**
 * Answers a sign-in that cannot go on. The person sees this page in a browser, so it says what to do; the error code
 * is for a client that reads the answer itself.
 */
export function sendSignInError(req: Request, res: Response, reason: keyof (typeof TEXTS)['cs'], error: { error: string; error_description: string }): void {
	res.status(400)
	if (!isBrowser(req)) {
		res.json(error)
		return
	}
	const language = pageLanguage(req)
	res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
		.type('html')
		.send(
			`<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Kreditožrouti</title>` +
				'<style>:root{color-scheme:light dark}body{font:1.125rem/1.5 system-ui,sans-serif;max-width:34rem;margin:15vh auto;padding:0 1.25rem}</style>' +
				`<h1>Kreditožrouti</h1><p>${TEXTS[language][reason]}</p></html>`
		)
}
