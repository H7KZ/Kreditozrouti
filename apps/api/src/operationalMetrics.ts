import { sql } from 'kysely'
import { mysql, redis } from '@api/clients'
import { collectCatalogAge, collectDataStores, collectRedisMemory } from '@api/metrics'
import ScrapePeriodService from '@api/Services/ScrapePeriodService'

/** Connects the metrics that ask MySQL and Redis at scrape time to the real clients. Call once per process. */
export function registerOperationalMetrics(): void {
	collectDataStores({
		mysql: () => sql`select 1`.execute(mysql),
		// A write, not a ping: a Redis that is full or cannot save still answers pings.
		redis: () => redis.set('metrics:probe', '1', 'EX', 60)
	})
	collectRedisMemory(() => redis.info('memory'))
	collectCatalogAge(() => ScrapePeriodService.getOpenPeriodAges())
}
