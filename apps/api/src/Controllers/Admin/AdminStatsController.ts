import type { AdminStatsResponse, DbTotals, ErrorMetrics, FacultyStats, QueueStats, StaleCourseCount } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import { sql, SqlBool } from 'kysely'
import { scraper } from '@api/bullmq'
import { mysql } from '@api/clients'
import { CourseTable, FacultyTable, StudyPlanTable } from '@api/Database/types'
import { ErrorLogService } from '@api/Services/ErrorLogService'

export type {
	AdminStatsResponse,
	CompletedJob,
	DbTotals,
	ErrorMetrics,
	FacultyStats,
	FailedJob,
	QueueStats,
	RecentError,
	SchedulerInfo,
	StaleCourseCount
} from '@kreditozrouti/types'

// Controller

export default async function AdminStatsController(req: Request, res: Response) {
	const { request, response } = scraper.queue
	const [requestCounts, responseCounts, schedulers, failedJobs, completedJobs, totals, facultyBreakdown, staleCounts, recentCount, errorMetrics] =
		await Promise.all([
			request.getJobCounts(),
			response.getJobCounts(),
			scraper.listSchedulers(),
			request.getFailed(0, 19),
			request.getCompleted(0, 19),
			getDbTotals(),
			getFacultyBreakdown(),
			getStaleCounts(),
			getRecentlyUpdatedCount(),
			getErrorMetrics()
		])

	return res.json({
		queue: {
			request: requestCounts as unknown as QueueStats,
			response: responseCounts as unknown as QueueStats
		},
		schedulers: schedulers.map(s => ({
			id: s.key,
			name: s.name ?? s.key,
			pattern: s.pattern ?? '(manual)',
			nextRun: s.next ? new Date(s.next).toISOString() : null
		})),
		database: {
			totals,
			facultyBreakdown,
			staleCourses: staleCounts,
			recentlyUpdated: recentCount
		},
		recentJobs: {
			failed: failedJobs.map(j => ({
				id: j.id,
				name: j.name,
				failedReason: j.failedReason,
				processedOn: j.processedOn,
				data: j.data as unknown as Record<string, unknown>
			})),
			completed: completedJobs.map(j => ({
				id: j.id,
				name: j.name,
				finishedOn: j.finishedOn,
				processedOn: j.processedOn,
				data: j.data as unknown as Record<string, unknown>
			}))
		},
		errorMetrics
	} satisfies AdminStatsResponse)
}

// Error Metrics Helper

async function getErrorMetrics(): Promise<ErrorMetrics> {
	const [hours, recent] = await Promise.all([ErrorLogService.hourly(), ErrorLogService.recent(50)])

	const last24hByStatus: Record<string, number> = {}
	const hourly: ErrorMetrics['hourly'] = hours.map(({ hour, byStatus }) => {
		const bucket = { hour: `${hour.slice(11)}:00`, errors4xx: 0, errors5xx: 0 }
		for (const [status, count] of Object.entries(byStatus)) {
			if (Number(status) >= 500) bucket.errors5xx += count
			else bucket.errors4xx += count
			last24hByStatus[status] = (last24hByStatus[status] ?? 0) + count
		}
		return bucket
	})

	const total4xx = Object.entries(last24hByStatus)
		.filter(([s]) => parseInt(s) < 500)
		.reduce((sum, [, n]) => sum + n, 0)
	const total5xx = Object.entries(last24hByStatus)
		.filter(([s]) => parseInt(s) >= 500)
		.reduce((sum, [, n]) => sum + n, 0)

	// Top error paths from recent
	const pathCounts: Record<string, number> = {}
	for (const e of recent) {
		pathCounts[e.path] = (pathCounts[e.path] ?? 0) + 1
	}
	const topPaths = Object.entries(pathCounts)
		.sort(([, a], [, b]) => b - a)
		.slice(0, 10)
		.map(([path, count]) => ({ path, count }))

	return {
		last24h: { total4xx, total5xx, byStatus: last24hByStatus, topPaths },
		hourly,
		recent
	}
}

// DB Helpers

async function getDbTotals(): Promise<DbTotals> {
	const [courses, plans, faculties] = await Promise.all([
		mysql
			.selectFrom(CourseTable._table)
			.select(eb => [eb.fn.countAll<string>().as('count')])
			.executeTakeFirst(),
		mysql
			.selectFrom(StudyPlanTable._table)
			.select(eb => [eb.fn.countAll<string>().as('count')])
			.executeTakeFirst(),
		mysql
			.selectFrom(FacultyTable._table)
			.select(eb => [eb.fn.countAll<string>().as('count')])
			.executeTakeFirst()
	])
	return {
		courses: Number(courses?.count ?? 0),
		studyPlans: Number(plans?.count ?? 0),
		faculties: Number(faculties?.count ?? 0)
	}
}

async function getFacultyBreakdown(): Promise<FacultyStats[]> {
	const rows = await mysql
		.selectFrom(CourseTable._table)
		.leftJoin(FacultyTable._table, 'insis_faculties.id', 'insis_courses.faculty_id')
		.select(eb => [
			'insis_courses.faculty_id',
			sql<string | null>`insis_faculties.title`.as('faculty_title'),
			eb.fn.countAll<string>().as('course_count'),
			sql<string>`AVG(TIMESTAMPDIFF(HOUR, insis_courses.updated_at, NOW()))`.as('avg_age_hours'),
			eb.fn.min('insis_courses.updated_at').as('oldest_updated_at'),
			eb.fn.max('insis_courses.updated_at').as('newest_updated_at')
		])
		.where('insis_courses.faculty_id', 'is not', null)
		.groupBy(['insis_courses.faculty_id', 'insis_faculties.title'])
		.orderBy('insis_courses.faculty_id', 'asc')
		.execute()

	return rows.map(r => ({
		facultyId: r.faculty_id ?? '',
		facultyTitle: r.faculty_title ?? null,
		courseCount: Number(r.course_count),
		avgAgeHours: Math.round(Number(r.avg_age_hours ?? 0)),
		oldestUpdatedAt: r.oldest_updated_at instanceof Date ? r.oldest_updated_at.toISOString() : String(r.oldest_updated_at),
		newestUpdatedAt: r.newest_updated_at instanceof Date ? r.newest_updated_at.toISOString() : String(r.newest_updated_at)
	}))
}

async function getStaleCounts(): Promise<StaleCourseCount[]> {
	const thresholds = [7, 14, 30, 60]
	return Promise.all(
		thresholds.map(async days => {
			const result = await mysql
				.selectFrom(CourseTable._table)
				.select(eb => [eb.fn.countAll<string>().as('count')])
				.where(sql<SqlBool>`insis_courses.updated_at < DATE_SUB(NOW(), INTERVAL ${days} DAY)`)
				.executeTakeFirst()
			return { thresholdDays: days, count: Number(result?.count ?? 0) }
		})
	)
}

async function getRecentlyUpdatedCount(): Promise<number> {
	const result = await mysql
		.selectFrom(CourseTable._table)
		.select(eb => [eb.fn.countAll<string>().as('count')])
		.where(sql<SqlBool>`insis_courses.updated_at > DATE_SUB(NOW(), INTERVAL 24 HOUR)`)
		.executeTakeFirst()
	return Number(result?.count ?? 0)
}
