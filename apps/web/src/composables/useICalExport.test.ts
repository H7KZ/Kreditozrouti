// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createICalLink } from '@web/services'
import { useICalExport } from './useICalExport'

vi.mock('@web/analytics', () => ({ default: { track: vi.fn() } }))
vi.mock('@web/services', () => ({ createICalLink: vi.fn().mockResolvedValue({ id: 'xyz' }) }))

afterEach(() => vi.unstubAllEnvs())

it('gives calendar apps a full address of the subscription', async () => {
	// A local .env sets another address; production has none.
	vi.stubEnv('VITE_API_URL', undefined)
	expect(await useICalExport().generateWebcalLink([], [], '2027-02-15', '2027-05-14')).toBe(`webcal://${window.location.host}/api/ical/xyz`)
	expect(createICalLink).toHaveBeenCalledWith({ units: [], configs: [], semesterStart: '2027-02-15', semesterEnd: '2027-05-14' })
})
