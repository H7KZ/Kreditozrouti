import path from 'path'
import { parseProxyHops } from '@kreditozrouti/core/utils'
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
	allowedOrigins: string[]
	/** Proxies between the visitor and this process that append to `X-Forwarded-For`. See `trustedProxyHops`. */
	trustedProxyHops: number
	commandToken: string | undefined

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

	isEnvProduction: () => boolean
	isEnvDevelopment: () => boolean
	isEnvLocal: () => boolean
}

const env = process.env.ENV ?? 'local'
const isLocal = env === 'local'

export const trustedProxyHops = (value: string | undefined, isLocalRun: boolean): number => parseProxyHops('API_TRUSTED_PROXY_HOPS', value, isLocalRun ? 0 : 1)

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

/** Origins as browsers send them, from a comma-separated list. */
export const parseAllowedOrigins = (value: string | undefined): string[] =>
	(value ?? '')
		.split(',')
		.map(origin => origin.trim())
		.filter(Boolean)

/** Names every setting the api cannot run with. Without this it fails later, with an error about something else. */
export function assertConfig({ port, mysql, redis }: Pick<Config, 'port' | 'mysql' | 'redis'>): void {
	const problems = [
		...(Number.isInteger(port) && port > 0 && port < 65_536 ? [] : ['API_PORT must be a number from 1 to 65535']),
		...(mysql.uri ? [] : ['MYSQL_URI is missing']),
		...(redis.uri ? [] : ['REDIS_URI is missing'])
	]
	if (problems.length > 0) throw new Error(`Invalid configuration: ${problems.join(', ')}`)
}

const config: Config = {
	env,

	port: Number(process.env.API_PORT ?? 40080),
	uri: process.env.API_URI ?? `http://localhost:${Number(process.env.API_PORT ?? 40080)}`,
	allowedOrigins: parseAllowedOrigins(process.env.API_ALLOWED_ORIGINS),
	trustedProxyHops: trustedProxyHops(process.env.API_TRUSTED_PROXY_HOPS, isLocal),
	commandToken: process.env.API_COMMAND_TOKEN,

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

	isEnvProduction: () => config.env === 'production' || config.env === 'prod',
	isEnvDevelopment: () => config.env === 'development' || config.env === 'dev',
	isEnvLocal: () => config.env === 'local'
}

export default config
