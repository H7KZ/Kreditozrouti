import type { ScraperInSISStudyPlans, ScraperInSISStudyPlansRequestJob } from '@kreditozrouti/types'
import { extractSemester, extractYear } from '@kreditozrouti/core/utils'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISParseError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISStudyPlanService from '@scraper/Services/ExtractInSISStudyPlanService'
import { createInSISClient, requestError } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { runWithConcurrency } from '@scraper/Utils/ConcurrencyUtils'
import { hasTitle } from '@scraper/Utils/HTMLUtils'

const MaxDrillDepth = 8
// Throughput tuning only, not a safety limit. The ceiling on requests reaching InSIS is enforced
// globally in InSISRateLimitService; see docs/adr/0002-global-insis-rate-limit-not-a-concurrency-knob.md.
const BFS_CONCURRENCY = 6

function readFaculties(html: string) {
	const faculties = ExtractInSISStudyPlanService.extractFaculties(html)
	if (faculties.length === 0) throw new InSISParseError('Study plan page lists no faculties')
	return faculties
}

/** Final plan URLs (leaves) and navigation URLs (branches) of one page. A dead end has neither, only the title. */
function readBranch(html: string) {
	const planUrls = ExtractInSISStudyPlanService.extractPlanUrls(html)
	const navigations = ExtractInSISStudyPlanService.extractNavigationUrls(html)
	if (planUrls.length === 0 && navigations.length === 0 && !hasTitle(html, 'Prohlídka studijních programů')) {
		throw new InSISParseError('Not a study plan page')
	}
	return { planUrls, navigations }
}

interface WalkPage {
	url: string
	depth: number
}

/** Where a walk through the hierarchy stands. */
export interface StudyPlanWalk {
	unread: WalkPage[]
	/** Every page found so far. Pages link to each other, and none is asked for twice. */
	found: string[]
	planUrls: string[]
}

export type StudyPlansJobData = ScraperInSISStudyPlansRequestJob & { walk?: StudyPlanWalk }

/**
 * Scrapes the InSIS study plans hierarchy.
 *
 * Performs breadth-first traversal of the faculty -> program -> specialization hierarchy,
 * collecting all study plan URLs. Optionally queues individual plan requests. A failed branch is counted and skipped;
 * a failed start page is thrown so BullMQ retries the job.
 *
 * @param saveWalk keeps the state of the walk with the job when InSIS has to be left alone, so the job goes on there
 * instead of asking for every page again.
 */
export default async function ScraperRequestInSISStudyPlansJob(
	data: StudyPlansJobData,
	saveWalk: (walk: StudyPlanWalk) => Promise<void>
): Promise<ScraperInSISStudyPlans> {
	const client = createInSISClient('study_plans')

	LoggerJobContext.add({ max_drill_depth: MaxDrillDepth, concurrency_limit: BFS_CONCURRENCY, resumed: data.walk !== undefined })

	const walk = data.walk ?? { unread: await readStartPages(client, data.faculties), found: [], planUrls: [] }
	const plans: ScraperInSISStudyPlans = { urls: await traverseHierarchy(client, walk, data.periods, saveWalk) }

	LoggerJobContext.add({
		total_plans_found: plans.urls.length
	})

	// Every scrape asks for periods that have plans, so an empty walk means the navigation changed.
	if (plans.urls.length === 0) recordSilentFailure('study_plans')

	await QueueService.addStudyPlansResponse(plans)

	// Queue individual plan requests if enabled
	if (plans.urls.length && data.auto_queue_study_plans) {
		LoggerJobContext.add({
			auto_queue_study_plans: true,
			total_plans_to_queue: plans.urls.length
		})

		await QueueService.queueStudyPlanRequests(plans.urls, url => ExtractInSISStudyPlanService.extractIdFromUrl(url))
	}

	return plans
}

async function readStartPages(client: ReturnType<typeof createInSISClient>, titles: string[] | undefined): Promise<WalkPage[]> {
	const result = await client.get(Config.insis.studyPlansUrl, readFaculties)
	if (!result.success) throw requestError(result, 'Study plan faculty list')

	LoggerJobContext.add({ faculty_urls_count: result.data.length })

	const wanted = titles?.map(title => title.toLowerCase()) ?? []
	return result.data.filter(f => wanted.length === 0 || wanted.includes(f.title.toLowerCase())).map(f => ({ url: f.url, depth: 0 }))
}

/** The navigation links to follow. Links to a period lead only to the wanted ones; below them everything counts. */
function wantedNavigations(
	page: WalkPage,
	navigations: ReturnType<typeof readBranch>['navigations'],
	periods: ScraperInSISStudyPlansRequestJob['periods']
): string[] {
	if (!periods?.length || page.url.includes('poc_obdobi=')) return navigations.map(nav => nav.url)

	return navigations
		.filter(nav => {
			const semester = nav.texts.map(t => extractSemester(t)).find(s => s !== null)
			const year = nav.texts.map(t => extractYear(t)).find(y => y !== null)
			return periods.some(period => semester === period.semester && year === period.year)
		})
		.map(nav => nav.url)
}

/**
 * Breadth-first traversal of the study plan hierarchy.
 * Returns all discovered final plan URLs.
 */
async function traverseHierarchy(
	client: ReturnType<typeof createInSISClient>,
	walk: StudyPlanWalk,
	periods: ScraperInSISStudyPlansRequestJob['periods'],
	saveWalk: (walk: StudyPlanWalk) => Promise<void>
): Promise<string[]> {
	const planUrls = new Set(walk.planUrls)
	const found = new Set([...walk.found, ...walk.unread.map(page => page.url)])
	const failed: WalkPage[] = []
	let level = walk.unread
	let round = 0

	while (level.length > 0) {
		let paused: InSISRateLimitError | undefined
		const branches = await runWithConcurrency(level, BFS_CONCURRENCY, async page => {
			if (paused) return 'unread'
			try {
				return await client.getSilent(page.url, readBranch)
			} catch (error) {
				if (!(error instanceof InSISRateLimitError)) throw error
				paused = error
				return 'unread'
			}
		})

		const unread: WalkPage[] = []
		const next: WalkPage[] = []

		for (const [index, branch] of branches.entries()) {
			const page = level[index]
			if (branch === 'unread') {
				unread.push(page)
			} else if (branch === null) {
				failed.push(page)
			} else {
				for (const url of branch.planUrls) planUrls.add(url)

				const depth = page.depth + 1
				if (depth === MaxDrillDepth) continue
				for (const url of wantedNavigations(page, branch.navigations, periods)) {
					if (found.has(url)) continue
					found.add(url)
					next.push({ url, depth })
				}
			}
		}

		if (paused) {
			// The pages that failed go along, because InSIS was in trouble when they did.
			await saveWalk({ unread: [...failed, ...unread, ...next], found: [...found], planUrls: [...planUrls] })
			throw paused
		}

		level = next
		round++

		LoggerJobContext.add({
			[`depth_${round}_urls`]: level.length,
			[`depth_${round}_plans`]: planUrls.size
		})
	}

	failed.forEach(() => recordSilentFailure('study_plans'))

	return [...planUrls]
}
