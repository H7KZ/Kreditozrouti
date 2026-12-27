import { EventEmitter, once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { instrumentWorker, startMetricsServer } from '@scraper/metrics'

it('counts a failed job once, when there are no attempts left', async () => {
	const server = startMetricsServer(0)
	await once(server, 'listening')
	const page = async () => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/metrics`)).text()

	const worker = Object.assign(new EventEmitter(), { name: 'q' })
	instrumentWorker(worker)
	const job = { name: 'read', processedOn: 1000 }
	worker.emit('failed', job)
	worker.emit('failed', job)
	expect(await page()).not.toContain('worker_jobs_total{queue="q"')

	worker.emit('failed', { ...job, finishedOn: 2000 })
	expect(await page()).toContain('worker_jobs_total{queue="q",job_name="read",outcome="failure"} 1')
	server.close()
})
