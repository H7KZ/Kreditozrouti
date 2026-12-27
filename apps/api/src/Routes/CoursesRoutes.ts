import { Router } from 'express'
import CoursesController from '@api/Controllers/Courses/CoursesController'
import { StudologController } from '@api/Controllers/Courses/StudologController'
import { CourseScraperController } from '@api/Controllers/Scraper/CourseScraperController'
import { withCache } from '@api/Middlewares/CacheMiddleware'
import { ParserJSONMiddleware } from '@api/Middlewares/ParserMiddleware'
import { scraperRateLimit, scrapeStatusRateLimit, studologRateLimit } from '@api/Middlewares/RateLimitMiddleware'
import { withinCapacity } from '@api/Utils/capacity'

/**
 * Router definition for course endpoints.
 *
 * @route /courses
 */
const CoursesRoutes = Router()

CoursesRoutes.post('/', ParserJSONMiddleware, withCache(300), withinCapacity(CoursesController))

// The limiter protects Studolog, so it sits behind the cache: cached answers cost a visitor nothing.
CoursesRoutes.get('/:ident/studolog', withCache(300, 'studolog'), studologRateLimit, (req, res) => StudologController.stats(req, res))

CoursesRoutes.post('/:id/scrape', scraperRateLimit(), (req, res) => CourseScraperController.trigger(req, res))
CoursesRoutes.get('/:id/scrape/status', scrapeStatusRateLimit, (req, res) => CourseScraperController.status(req, res))

export default CoursesRoutes
