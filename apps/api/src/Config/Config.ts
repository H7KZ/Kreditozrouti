import { randomBytes } from 'crypto'
import path from 'path'
import dotenv from 'dotenv'

try {
	dotenv.config({
		path: [path.resolve(process.cwd(), '../../../../.env'), path.resolve(process.cwd(), '../../.env'), path.resolve(process.cwd(), '.env')]
	})
} catch {
	console.warn('No .env file found')
}

interface Config {
	/** Current runtime environment (e.g., 'development', 'production'). */
	env: string
	port: number
	/** Full public URI of the API. */
	uri: string
	/** Top-level domain for cookie and session scoping. */
	domain: string
	allowedOrigins: string[]
	sessionSecret: string
	commandToken: string | undefined

	fileDestination: string

	google: {
		user: string
		appPassword: string
	}

	web: {
		uri: string
		createURL: (path: string) => string
	}

	redis: {
		uri: string
		password: string | undefined
	}

	mysql: {
		uri: string
	}

	cacheDisabled: boolean

	studolog: {
		/** Partner key for api.studolog.cz. Empty disables the ratings. */
		apiKey: string
	}

	bugReport: {
		/** Discord webhook that receives bug reports. A secret. Empty disables the feature. */
		webhookUrl: string
	}

	/** The running build, stamped into the image at build time; reported as app_build_info. */
	build: {
		version: string
		commit: string
	}

	isEmailEnabled: () => boolean
	isEnvProduction: () => boolean
	isEnvDevelopment: () => boolean
	isEnvLocal: () => boolean
}

const env = process.env.ENV ?? 'local'
const isProduction = env === 'production' || env === 'prod'

/**
 * Resolve the session secret. In production it must be provided explicitly;
 * a missing value is a fatal misconfiguration. In dev/local, fall back to an
 * ephemeral random secret (regenerated each boot) so no weak default ships.
 */
function resolveSessionSecret(): string {
	const secret = process.env.API_SESSION_SECRET
	if (secret) return secret
	if (isProduction) {
		throw new Error('API_SESSION_SECRET is required in production')
	}
	return randomBytes(32).toString('hex')
}

/**
 * Accepts only an https Discord webhook URL, so a wrong value cannot send visitors' reports elsewhere. Anything else
 * disables the bug report form: an optional feature must not keep the API from starting.
 */
export function resolveDiscordWebhookUrl(value: string | undefined): string {
	if (!value) return ''
	if (/^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/.test(value)) return value
	console.warn('DISCORD_BUG_WEBHOOK_URL is not a Discord webhook URL; bug reports are disabled')
	return ''
}

const config: Config = {
	env,

	port: Number(process.env.API_PORT ?? 40080),
	uri: process.env.API_URI ?? `http://localhost:${Number(process.env.API_PORT ?? 40080)}`,
	domain: process.env.API_DOMAIN ?? 'localhost',
	allowedOrigins: (process.env.API_ALLOWED_ORIGINS ?? '').split(','),
	sessionSecret: resolveSessionSecret(),
	commandToken: process.env.API_COMMAND_TOKEN,

	fileDestination: process.env.API_FILE_DESTINATION ?? 'uploads/',

	google: {
		user: process.env.GOOGLE_USER ?? '',
		appPassword: process.env.GOOGLE_APP_PASSWORD ?? ''
	},

	web: {
		uri: process.env.WEB_URI ?? 'http://localhost:45173',
		createURL: (path: string) => `${config.web.uri}${path}`
	},

	redis: {
		uri: process.env.REDIS_URI ?? '',
		password: process.env.REDIS_PASSWORD
	},

	mysql: {
		uri: process.env.MYSQL_URI ?? ''
	},

	cacheDisabled: process.env.API_CACHE_DISABLED === 'true',

	studolog: {
		apiKey: process.env.API_STUDOLOG_KEY ?? ''
	},

	bugReport: {
		webhookUrl: resolveDiscordWebhookUrl(process.env.DISCORD_BUG_WEBHOOK_URL)
	},

	build: {
		version: process.env.APP_VERSION ?? 'unknown',
		commit: process.env.GIT_SHA ?? 'unknown'
	},

	isEmailEnabled: () => config.google.user.length > 0 && config.google.appPassword.length > 0,
	isEnvProduction: () => config.env === 'production' || config.env === 'prod',
	isEnvDevelopment: () => config.env === 'development' || config.env === 'dev',
	isEnvLocal: () => config.env === 'local'
}

export default config
