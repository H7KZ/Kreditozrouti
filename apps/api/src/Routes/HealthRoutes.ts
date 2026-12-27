import { Router } from 'express'
import Config from '@api/Config/Config'
import { HealthService } from '@api/Services/HealthService'

const HealthRoutes = Router()

/** The running build. Asked from outside by the deploy gate, the origin probe and people. */
HealthRoutes.get('/health', (_req, res) => {
	res.json({ status: 'ok', version: Config.build.version, commit: Config.build.commit })
})

/**
 * Whether the router may send requests here; asked by Traefik and the container's healthcheck. It leaves the stores out on purpose:
 * every replica loses them at the same moment, and with no replica left nothing is served, not even what works without them. A
 * release that cannot reach its stores never gets this far, because the process listens only after it has used both.
 */
HealthRoutes.get('/serving', (_req, res) => {
	res.status(HealthService.isStopping() ? 503 : 200).json({ status: HealthService.isStopping() ? 'stopping' : 'ok' })
})

/** The state of the stores, for people and alerts. Routes nothing. */
HealthRoutes.get('/ready', async (_req, res) => {
	const stores = await HealthService.storeStates()
	const isReady = stores.mysql === 'up' && stores.redis === 'up' && !HealthService.isStopping()
	res.status(isReady ? 200 : 503).json({ status: isReady ? 'ok' : 'degraded', ...stores })
})

export default HealthRoutes
