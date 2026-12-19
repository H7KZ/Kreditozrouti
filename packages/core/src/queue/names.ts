/** BullMQ queue of scraper request jobs (InSIS fetch and extract tasks), consumed by apps/scraper. The name is a wire contract. */
export const ScraperRequestQueue = 'ScraperRequestQueue'
/** BullMQ queue of scraper results, consumed by the API response worker (apps/api/src/bullmq.ts). The name is a wire contract. */
export const ScraperResponseQueue = 'ScraperResponseQueue'
/** Repeatable scheduler on the response queue that starts the study plan scrape while a registration is near. */
export const ScraperInSISStudyPlansRequestScheduler = 'ScraperInSISStudyPlansRequestScheduler'
/** Repeatable scheduler on the request queue that starts the academic schedules scrape. */
export const ScraperInSISAcademicSchedulesRequestScheduler = 'ScraperInSISAcademicSchedulesRequestScheduler'
/** Repeatable scheduler on the request queue that starts the faculty timetable scrape. */
export const ScraperInSISFacultyTimetablesRequestScheduler = 'ScraperInSISFacultyTimetablesRequestScheduler'
/** Repeatable scheduler on the response queue that starts the catalog scrape while a registration is near. */
export const ScraperInSISCatalogRequestScheduler = 'ScraperInSISCatalogRequestScheduler'
/** Repeatable scheduler on the response queue that runs the gap sweep that finds study plan courses missing for the period being planned. */
export const ScraperInSISGapSweeperScheduler = 'ScraperInSISGapSweeperScheduler'
