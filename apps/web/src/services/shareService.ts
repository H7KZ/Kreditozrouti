import type { ShareCreateResponse, ShareGetResponse } from '@kreditozrouti/types'
import type { SelectedCourseUnit } from '@web/types'
import api, { quietApi } from '@web/api'

export async function createShare(units: SelectedCourseUnit[]): Promise<string> {
	const { data } = await api.post<ShareCreateResponse>('/share', { units })
	return data.id
}

/** Rejects without a global alert: the share page explains the failure itself. */
export async function fetchShare(id: string): Promise<ShareGetResponse['units']> {
	const { data } = await quietApi.get<ShareGetResponse>(`/share/${encodeURIComponent(id)}`)
	return data.units
}
