import type { CourseWithRelationsDTO } from '@kreditozrouti/types'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { computed, onScopeDispose, ref, toValue, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useIntersectionObserver } from '@vueuse/core'
import { fetchStudologStats } from '@web/services'
import { formatRating } from '@web/utils/rating'
import { createStudologLoader } from '@web/utils/studologLoader'

/** A row must stay in view this long before its rating is read, so scrolling past costs nothing. */
const DWELL_MS = 400

const loader = createStudologLoader({ fetchStats: fetchStudologStats })

/** Takes over the ratings that came with a page of courses, so only courses the server has not looked up yet are asked for. */
export function keepStudologStats(courses: Pick<CourseWithRelationsDTO, 'ident' | 'studolog'>[]) {
	for (const { ident, studolog } of courses) if (studolog !== undefined) loader.keep(ident, studolog)
}

/**
 * Student rating of one course. With `visibleIn` it loads once that element has been on screen for a moment;
 * without it, right away and ahead of the rows. Every caller shares the loaded ratings.
 */
export function useStudologStats(ident: MaybeRefOrGetter<string>, visibleIn?: Ref<HTMLElement | null>) {
	const { locale, t, te } = useI18n()

	const wanted = ref(!visibleIn)

	if (visibleIn) {
		let timer: ReturnType<typeof setTimeout> | undefined
		useIntersectionObserver(visibleIn, ([entry]) => {
			clearTimeout(timer)
			if (entry?.isIntersecting) timer = setTimeout(() => (wanted.value = true), DWELL_MS)
			else wanted.value = false
		})
		onScopeDispose(() => clearTimeout(timer))
	}

	watch(
		[() => toValue(ident), wanted],
		([current, isWanted], _previous, onCleanup) => {
			if (!isWanted) return
			loader.request(current, !visibleIn)
			onCleanup(() => loader.cancel(current))
		},
		{ immediate: true }
	)

	const stats = computed(() => loader.ratings.get(toValue(ident)) ?? null)
	const isLoaded = computed(() => loader.ratings.has(toValue(ident)))

	const scoreLabel = computed(() => {
		const score = stats.value?.score
		if (score == null) return null
		return formatRating(score, locale.value)
	})

	const difficultyLabel = computed(() => {
		const difficulty = stats.value?.difficulty
		if (!difficulty) return null
		const key = `studologDifficulties.${difficulty}`
		return te(key) ? t(key) : difficulty
	})

	return { stats, isLoaded, scoreLabel, difficultyLabel }
}
