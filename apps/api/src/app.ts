import '@api/types'
import compression from 'compression'
import cors, { CorsOptions } from 'cors'
import express from 'express'
import helmet from 'helmet'
import responseTime from 'response-time'
import Config from '@api/Config/Config'
import ErrorHandler from '@api/Handlers/ErrorHandler'
import { metricsHandler, metricsMiddleware } from '@api/metrics'
import LoggerMiddleware from '@api/Middlewares/LoggerMiddleware'
import RetryAfterMiddleware from '@api/Middlewares/RetryAfterMiddleware'
import { Paths } from '@api/paths'
import AdminRoutes from '@api/Routes/AdminRoutes'
import BugReportRoutes from '@api/Routes/BugReportRoutes'
import CommandsRoutes from '@api/Routes/CommandsRoutes'
import CoursesRoutes from '@api/Routes/CoursesRoutes'
import HealthRoutes from '@api/Routes/HealthRoutes'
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
	exposedHeaders: ['Retry-After'],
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

// Decides which address limits count.
app.set('trust proxy', Config.trustedProxyHops)

app.use(RetryAfterMiddleware)
// Before the logger and the metrics: a check every few seconds is not traffic.
app.use(HealthRoutes)
app.use(compression({}))
app.use(LoggerMiddleware)

// Metrics
app.use(responseTime())
app.use(metricsMiddleware)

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
