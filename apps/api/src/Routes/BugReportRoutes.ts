import { Router } from 'express'
import { BugReportController } from '@api/Controllers/BugReport/BugReportController'
import { ParserJSONMiddleware } from '@api/Middlewares/ParserMiddleware'
import { bugReportRateLimit } from '@api/Middlewares/RateLimitMiddleware'

const BugReportRoutes = Router()

BugReportRoutes.post('/', bugReportRateLimit, ParserJSONMiddleware, (req, res) => BugReportController.submit(req, res))

export default BugReportRoutes
