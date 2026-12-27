import { ref, watch } from 'vue'
import { STORAGE_KEYS } from '@web/constants/storage'
import { loadFromStorage, saveToStorage } from '@web/utils/localstorage'

const basketIds = ref<number[]>(loadFromStorage<number[]>(STORAGE_KEYS.OPTIMIZER_BASKET) ?? [])

watch(
	basketIds,
	ids => {
		saveToStorage(STORAGE_KEYS.OPTIMIZER_BASKET, ids)
	},
	{ deep: true }
)

export function useOptimizerBasket() {
	function add(id: number) {
		if (!basketIds.value.includes(id)) basketIds.value.push(id)
	}

	function remove(id: number) {
		basketIds.value = basketIds.value.filter(x => x !== id)
	}

	function has(id: number): boolean {
		return basketIds.value.includes(id)
	}

	return { basketIds, add, remove, has }
}
