import type { OptimizeRequest, OptimizeResponseDTO, SolverConstraints } from '@kreditozrouti/types'
import { ref } from 'vue'
import analytics from '@web/analytics'
import { STORAGE_KEYS } from '@web/constants/storage'
import { postOptimize } from '@web/services'
import { loadFromStorage, saveToStorage } from '@web/utils/localstorage'

export function useOptimizer() {
	const loading = ref(false)

	async function optimize(request: OptimizeRequest): Promise<OptimizeResponseDTO> {
		loading.value = true
		try {
			const response = await postOptimize(request)
			analytics.track('timetable_optimized', {
				mode: request.mode,
				candidate_count: response.full_candidates?.length ?? 0
			})
			return response
		} finally {
			loading.value = false
		}
	}

	function saveConstraints(constraints: SolverConstraints): void {
		saveToStorage(STORAGE_KEYS.OPTIMIZER_CONSTRAINTS, constraints)
	}

	function loadConstraints(): SolverConstraints {
		return loadFromStorage<SolverConstraints>(STORAGE_KEYS.OPTIMIZER_CONSTRAINTS) ?? {}
	}

	return { loading, optimize, saveConstraints, loadConstraints }
}
