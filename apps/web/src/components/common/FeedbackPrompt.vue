<script setup lang="ts">
import type { FeedbackPayload, FeedbackThumbs } from '@web/types'
import { nextTick, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import IconAngry from '~icons/lucide/angry'
import IconFrown from '~icons/lucide/frown'
import IconLaugh from '~icons/lucide/laugh'
import IconMeh from '~icons/lucide/meh'
import IconSmile from '~icons/lucide/smile'
import IconThumbsDown from '~icons/lucide/thumbs-down'
import IconThumbsUp from '~icons/lucide/thumbs-up'
import IconX from '~icons/lucide/x'
import { useFeedbackStore } from '@web/stores'
import { useAnnouncerStore } from '@web/stores/announcer.store'
import { FEEDBACK_MESSAGE_MAX_LENGTH } from '@web/utils/feedback'

const { t } = useI18n()
const feedbackStore = useFeedbackStore()
const announcerStore = useAnnouncerStore()
const card = useTemplateRef<HTMLElement>('card')

// Chosen sentiment lives in local state until the user submits or closes -
// nothing is reported to analytics on selection alone. The 1-5 rating and the
// comment are optional enrichment; a thumb alone is a complete answer.
const chosen = ref<FeedbackThumbs | null>(null)
const rating = ref<number | null>(null)
const message = ref('')

const thumbs: { value: FeedbackThumbs; icon: typeof IconThumbsUp; labelKey: string }[] = [
	{ value: 'up', icon: IconThumbsUp, labelKey: 'feedback.thumbsUp' },
	{ value: 'down', icon: IconThumbsDown, labelKey: 'feedback.thumbsDown' }
]

const ratings: { value: number; icon: typeof IconSmile; labelKey: string }[] = [
	{ value: 1, icon: IconAngry, labelKey: 'feedback.ratings.terrible' },
	{ value: 2, icon: IconFrown, labelKey: 'feedback.ratings.poor' },
	{ value: 3, icon: IconMeh, labelKey: 'feedback.ratings.okay' },
	{ value: 4, icon: IconSmile, labelKey: 'feedback.ratings.good' },
	{ value: 5, icon: IconLaugh, labelKey: 'feedback.ratings.great' }
]

// The card opens by itself and must not take the focus from somebody who is typing, so it is only announced.
watch(
	() => feedbackStore.visible,
	visible => {
		if (visible) announcerStore.announce(t('feedback.announcement'))
	},
	{ immediate: true }
)

function choose(thumbs: FeedbackThumbs) {
	chosen.value = thumbs
}

function buildPayload(thumbs: FeedbackThumbs): FeedbackPayload {
	return { thumbs, rating: rating.value ?? undefined, message: message.value }
}

/** Removing the card would drop the focus to the top of the document, so it goes to the page content. */
async function keepFocus(closeCard: () => void) {
	const hadFocus = card.value?.contains(document.activeElement)
	closeCard()
	await nextTick()
	const main = document.getElementById('main-content')
	if (!hadFocus || !main) return
	main.tabIndex = -1
	main.classList.add('outline-none')
	main.focus({ preventScroll: true })
}

function submit() {
	const thumbs = chosen.value
	if (thumbs) void keepFocus(() => feedbackStore.submit(buildPayload(thumbs)))
}

function close() {
	// Closing after a thumb was chosen still reports that partial sentiment
	// (with any rating/comment already entered); closing with no thumb chosen
	// reports nothing.
	if (chosen.value) submit()
	else void keepFocus(() => feedbackStore.dismiss())
}
</script>

<template>
	<Teleport to="body">
		<div
			v-if="feedbackStore.visible"
			ref="card"
			class="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-96"
			role="dialog"
			aria-modal="false"
			aria-labelledby="feedback-title"
			@keydown.esc="close"
		>
			<div class="rounded-t-lg border border-(--insis-border) bg-(--insis-surface) p-4 shadow-xl sm:rounded-lg">
				<div class="mb-4 flex items-start justify-between gap-4">
					<h2 id="feedback-title" class="text-base font-semibold text-(--insis-text)">
						{{ t('feedback.title') }}
					</h2>
					<button type="button" class="insis-icon-btn shrink-0" :aria-label="t('common.close')" @click="close">
						<IconX class="h-5 w-5" />
					</button>
				</div>

				<div class="flex items-center justify-center gap-4">
					<button
						v-for="thumb in thumbs"
						:key="thumb.value"
						type="button"
						class="flex h-14 w-14 cursor-pointer items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--insis-blue)"
						:class="
							chosen === thumb.value
								? 'border-(--insis-blue) bg-(--insis-blue)/10 text-(--insis-link)'
								: 'border-(--insis-border) text-(--insis-text-2) hover:border-(--insis-blue)'
						"
						:aria-label="t(thumb.labelKey)"
						:aria-pressed="chosen === thumb.value"
						@click="choose(thumb.value)"
					>
						<component :is="thumb.icon" class="h-6 w-6" />
					</button>
				</div>

				<template v-if="chosen">
					<fieldset class="mt-4">
						<legend class="mb-2 text-sm text-(--insis-text-2)">
							{{ t('feedback.ratingScaleLabel') }}
						</legend>
						<div class="grid grid-cols-5 gap-1">
							<label
								v-for="option in ratings"
								:key="option.value"
								class="relative flex cursor-pointer flex-col items-center gap-1 rounded-lg border px-1 py-2 text-xs transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-(--insis-blue)"
								:class="
									rating === option.value
										? 'border-(--insis-blue) bg-(--insis-blue)/10 font-semibold text-(--insis-link)'
										: 'border-transparent text-(--insis-text-2) hover:border-(--insis-blue)'
								"
							>
								<input v-model="rating" type="radio" name="feedback-rating" class="sr-only" :value="option.value" />
								<component :is="option.icon" class="h-7 w-7" aria-hidden="true" />
								{{ t(option.labelKey) }}
							</label>
						</div>
					</fieldset>

					<div class="mt-4">
						<label for="feedback-comment" class="mb-2 block text-sm text-(--insis-text-2)">
							{{ t('feedback.commentLabel') }}
						</label>
						<textarea
							id="feedback-comment"
							v-model="message"
							:maxlength="FEEDBACK_MESSAGE_MAX_LENGTH"
							rows="3"
							class="w-full rounded-md border border-(--insis-border) bg-(--insis-surface) p-2 text-sm text-(--insis-text) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--insis-blue)"
							:placeholder="t('feedback.commentPlaceholder')"
							aria-describedby="feedback-comment-hint"
						/>
						<p id="feedback-comment-hint" class="mt-1 text-xs text-(--insis-text-3)">
							{{ t('feedback.piiHint') }}
						</p>
					</div>

					<div class="mt-4 flex justify-end">
						<button type="button" class="insis-btn insis-btn-primary" @click="submit">
							{{ t('feedback.submit') }}
						</button>
					</div>
				</template>
			</div>
		</div>
	</Teleport>
</template>
