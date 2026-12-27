import { Router } from 'express'
import OptimizeController from '@api/Controllers/Optimize/OptimizeController'
import { ParserJSONMiddleware } from '@api/Middlewares/ParserMiddleware'
import { optimizeRateLimit } from '@api/Middlewares/RateLimitMiddleware'
import { withinCapacity } from '@api/Utils/capacity'

/**
 * Router definition for the timetable optimizer endpoint.
 *
 * @route /optimize
 */
const OptimizeRoutes = Router()

OptimizeRoutes.post('/', ParserJSONMiddleware, optimizeRateLimit, withinCapacity(OptimizeController))

export default OptimizeRoutes
