import type { ShareableUnit, ShareGetResponse } from '@kreditozrouti/types'
import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ShareCreateController from '@api/Controllers/Share/ShareCreateController'
import ShareGetController from '@api/Controllers/Share/ShareGetController'

const stored = vi.hoisted(() => new Map<string, string>())
vi.mock('@api/clients', () => ({
	redis: {
		set: (key: string, value: string) => void stored.set(key, value),
		get: (key: string) => stored.get(key) ?? null,
		expire: vi.fn()
	}
}))

const unit: ShareableUnit = {
	courseId: 1,
	courseIdent: '4DM201',
	courseTitle: 'Základy demografie',
	courseTitleCs: 'Základy demografie',
	courseTitleEn: 'Elements of Demography',
	unitId: 1,
	unitType: 'lecture',
	slotId: 11,
	day: 'monday',
	timeFrom: 600,
	timeTo: 690,
	period: { semester: 'LS', year: 2026 }
}

async function answerOf<T>(controller: (req: Request, res: Response) => Promise<unknown>, request: object): Promise<T> {
	const json = vi.fn()
	await controller(request as Request, { status: () => ({ json }) } as unknown as Response)
	return json.mock.calls[0][0] as T
}

async function share(units: ShareableUnit[]): Promise<ShareGetResponse> {
	const { id } = await answerOf<{ id: string }>(ShareCreateController, { body: { units } })
	return answerOf(ShareGetController, { params: { id } })
}

beforeEach(() => stored.clear())

describe('a shared timetable', () => {
	it('says when it was made and for which semester', async () => {
		const { units, createdAt } = await share([unit])
		expect(units).toEqual([unit])
		expect(Date.now() - Date.parse(createdAt!)).toBeLessThan(60_000)
	})

	it('opens with everything the student saw, for weekly classes and for classes on a date', async () => {
		const seen = { location: 'RB 211', lecturer: 'Jan Novák', ects: 5, snapshotAvailableTypes: ['lecture', 'exercise'] } satisfies Partial<ShareableUnit>
		const inOddWeeks: ShareableUnit = { ...unit, ...seen, weeks: 'odd' }
		const onDate: ShareableUnit = { ...unit, ...seen, slotId: 12, day: undefined, date: '05.04.2027' }
		expect((await share([inOddWeeks, onDate])).units).toEqual([inOddWeeks, onDate])
	})

	it('can hold a class InSIS lists without a time', async () => {
		const untimed = { ...unit, day: undefined, timeFrom: null, timeTo: null }
		expect((await share([untimed])).units[0]).toMatchObject({ timeFrom: null, timeTo: null })
	})

	it('opens from a link made before the date was stored', async () => {
		stored.set('share:old', JSON.stringify([unit]))
		expect(await answerOf(ShareGetController, { params: { id: 'old' } })).toEqual({ units: [unit] })
	})
})
