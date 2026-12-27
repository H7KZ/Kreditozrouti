import { Router } from 'express'
import StudyPlanCoursesController from '@api/Controllers/StudyPlans/StudyPlanCoursesController'
import StudyPlansController from '@api/Controllers/StudyPlans/StudyPlansController'
import { withCache } from '@api/Middlewares/CacheMiddleware'
import { ParserJSONMiddleware } from '@api/Middlewares/ParserMiddleware'
import { withinCapacity } from '@api/Utils/capacity'

/**
 * Router definition for study plan endpoints.
 *
 * @route /study_plans
 */
const StudyPlansRoutes = Router()

StudyPlansRoutes.post('/', ParserJSONMiddleware, withCache(300), withinCapacity(StudyPlansController))

StudyPlansRoutes.post('/courses', ParserJSONMiddleware, withCache(300), withinCapacity(StudyPlanCoursesController))

export default StudyPlansRoutes
