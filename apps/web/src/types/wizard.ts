import type { InSISSemester } from '@kreditozrouti/types'

export interface SelectedStudyPlan {
	id: number
	ident: string | null
	title: string | null
	year: number | null
	semester: InSISSemester | null
}

export interface PersistedWizardState {
	facultyId: string | null
	year: number | null
	semester: InSISSemester
	selectedStudyPlans: SelectedStudyPlan[]
	completedCourseIdents: string[]
	completed: boolean
	currentStep?: number
}
