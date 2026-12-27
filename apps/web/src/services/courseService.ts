import type { CoursesFilter, CoursesResponseDTO, StudologStatsDTO, StudologStatsResponseDTO } from '@kreditozrouti/types'
import api, { quietApi } from '@web/api'

/** `signal` takes the question back once another one has replaced it. */
export async function fetchCourses(filters: Partial<CoursesFilter>, signal?: AbortSignal): Promise<CoursesResponseDTO> {
	const response = await api.post<CoursesResponseDTO>('/courses', filters, { signal })
	return response.data
}

/** Null means Studolog has no rating. Rejects when it could not be asked, for example over the rate limit. */
export async function fetchStudologStats(ident: string): Promise<StudologStatsDTO | null> {
	const response = await quietApi.get<StudologStatsResponseDTO>(`/courses/${encodeURIComponent(ident)}/studolog`)
	return response.data.stats
}

export class RateLimitedError extends Error {
	readonly type = 'RATE_LIMITED' as const

	constructor() {
		super('Rate limited')
		this.name = 'RateLimitedError'
	}
}

export async function triggerCourseScrape(courseId: number): Promise<{ jobId: string }> {
	const response = await api.post<{ jobId: string }>(
		`/courses/${courseId}/scrape`,
		{},
		{
			// Treat 429 as a non-error response so the global alert interceptor is bypassed.
			// The composable checks response.status and throws RateLimitedError itself.
			validateStatus: s => s === 202 || s === 429
		}
	)
	if (response.status === 429) {
		throw new RateLimitedError()
	}
	return response.data
}
