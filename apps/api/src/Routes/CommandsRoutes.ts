import { Router } from 'express'
import RetryFailedInSISScrapesController from '@api/Controllers/Commands/RetryFailedInSISScrapesController'
import RunInSISAcademicSchedulesScraperController from '@api/Controllers/Commands/RunInSISAcademicSchedulesScraperController'
import RunInSISCatalogScraperController from '@api/Controllers/Commands/RunInSISCatalogScraperController'
import RunInSISCourseScraperController from '@api/Controllers/Commands/RunInSISCourseScraperController'
import RunInSISFacultyTimetablesScraperController from '@api/Controllers/Commands/RunInSISFacultyTimetablesScraperController'
import RunInSISStudyPlanScraperController from '@api/Controllers/Commands/RunInSISStudyPlanScraperController'
import RunInSISStudyPlansScraperController from '@api/Controllers/Commands/RunInSISStudyPlansScraperController'
import RunInSISSweeperController from '@api/Controllers/Commands/RunInSISSweeperController'
import CommandMiddleware from '@api/Middlewares/CommandMiddleware'
import { ParserJSONMiddleware } from '@api/Middlewares/ParserMiddleware'

/**
 * Router definition for System Commands and Scrapers.
 * Protected by a specialized Command Token middleware.
 *
 * @route /commands
 */
const CommandsRoutes = Router()

CommandsRoutes.post('/insis/catalog', ParserJSONMiddleware, CommandMiddleware, RunInSISCatalogScraperController)
CommandsRoutes.post('/insis/course', ParserJSONMiddleware, CommandMiddleware, RunInSISCourseScraperController)

CommandsRoutes.post('/insis/studyplans', ParserJSONMiddleware, CommandMiddleware, RunInSISStudyPlansScraperController)
CommandsRoutes.post('/insis/studyplan', ParserJSONMiddleware, CommandMiddleware, RunInSISStudyPlanScraperController)

CommandsRoutes.post('/insis/academic-schedules', ParserJSONMiddleware, CommandMiddleware, RunInSISAcademicSchedulesScraperController)
CommandsRoutes.post('/insis/faculty-timetables', ParserJSONMiddleware, CommandMiddleware, RunInSISFacultyTimetablesScraperController)
CommandsRoutes.post('/insis/sweep', CommandMiddleware, RunInSISSweeperController)

CommandsRoutes.post('/insis/retry-failed', ParserJSONMiddleware, CommandMiddleware, RetryFailedInSISScrapesController)

export default CommandsRoutes
