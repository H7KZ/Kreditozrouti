import '@api/types'
import type { SessionOptions } from 'express-session'
import compression from 'compression'
import { RedisStore } from 'connect-redis'
import cors, { CorsOptions } from 'cors'
import express from 'express'
import session from 'express-session'
import helmet from 'helmet'
import { sql } from 'kysely'
import responseTime from 'response-time'
import { mysql, redis } from '@api/clients'
import Config from '@api/Config/Config'
import ErrorHandler from '@api/Handlers/ErrorHandler'
import { metricsHandler, metricsMiddleware } from '@api/metrics'
import LoggerMiddleware from '@api/Middlewares/LoggerMiddleware'
import { Paths } from '@api/paths'
import AdminRoutes from '@api/Routes/AdminRoutes'
import BugReportRoutes from '@api/Routes/BugReportRoutes'
import CommandsRoutes from '@api/Routes/CommandsRoutes'
import CoursesRoutes from '@api/Routes/CoursesRoutes'
import ICalRoutes from '@api/Routes/ICalRoutes'
import OptimizeRoutes from '@api/Routes/OptimizeRoutes'
import ShareRoutes from '@api/Routes/ShareRoutes'
import StudyPlansRoutes from '@api/Routes/StudyPlansRoutes'
import V1Routes from '@api/Routes/V1Routes'

const app = express()

// CORS Configuration
const corsOptions: CorsOptions = {
	optionsSuccessStatus: 200, // Support legacy browsers/devices
	origin: Config.allowedOrigins,
	credentials: true
}

app.use('/assets', express.static(Paths.assets))
// The partner API (/v1) sets its own CORS headers per API key (PartnerCorsMiddleware); the web app's
// allowlist, which also allows credentials, must neither answer its preflights nor decorate its responses.
const exceptPartnerApi =
	(handler: express.RequestHandler): express.RequestHandler =>
	(req, res, next) =>
		req.path === '/v1' || req.path.startsWith('/v1/') ? next() : handler(req, res, next)

app.options('/{*any}', exceptPartnerApi(cors(corsOptions)))
app.use(exceptPartnerApi(cors(corsOptions)))

app.use(helmet())
app.disable('x-powered-by')

/**
 * Session Configuration.
 */
const sessionOptions: SessionOptions = {
	store: new RedisStore({ client: redis, prefix: 'session:' }),
	secret: Config.sessionSecret,
	resave: false,
	saveUninitialized: false,
	rolling: true,
	cookie: {
		maxAge: 1000 * 60 * 60 * 24 // 1 day
	}
}

if (!Config.isEnvLocal()) {
	app.set('trust proxy', 1)

	const cookies: session.CookieOptions = sessionOptions.cookie! as session.CookieOptions

	cookies.secure = true
	cookies.httpOnly = true
	cookies.domain = Config.domain
	cookies.sameSite = 'none'
}

app.use(session(sessionOptions))
app.use(compression({}))
app.use(LoggerMiddleware)

// Metrics
app.use(responseTime())
app.use(metricsMiddleware)

// Liveness plus the running build; the deploy gate and probes need only the 200.
app.use('/health', (_req, res) => res.status(200).json({ status: 'ok', version: Config.build.version, commit: Config.build.commit }))
// Readiness for the container healthcheck and the deploy gate: MySQL and Redis must answer.
app.get('/ready', async (_req, res) => {
	try {
		await sql`select 1`.execute(mysql)
		await redis.ping()
		res.status(200).send('OK')
	} catch {
		res.status(503).send('NOT READY')
	}
})
app.get('/metrics', metricsHandler)

// Routes
app.use('/courses', CoursesRoutes)
app.use('/optimize', OptimizeRoutes)
app.use('/study_plans', StudyPlansRoutes)
app.use('/share', ShareRoutes)
app.use('/ical', ICalRoutes)
app.use('/bug-report', BugReportRoutes)
app.use('/commands', CommandsRoutes)
app.use('/admin', AdminRoutes)
app.use('/v1', V1Routes)

// Error Handling
app.use(ErrorHandler)

export default app
