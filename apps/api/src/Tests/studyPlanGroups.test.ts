import { parseGroupCode } from '@kreditozrouti/core/utils'
import { expect, it } from 'vitest'

/** Group codes of study plans, with the group and category students see. */
it.each([
	['oP', 'field_specific_bachelor', 'compulsory'],
	['oBP', 'field_specific_bachelor', 'compulsory'],
	['oV1', 'field_specific_bachelor', 'elective'],
	['oJ1', 'field_specific_bachelor', 'language'],
	['oSZ', 'field_specific_bachelor', 'state_exam'],
	['oVOR', 'field_specific_bachelor', 'beyond_scope'],
	['hP', 'field_specific_master', 'compulsory'],
	['eSZ1', 'field_specific_master', 'state_exam'],
	['eV', 'field_specific_master', 'elective'],
	['fJP2', 'faculty_specific', 'language'],
	['fJV', 'faculty_specific', 'language'],
	['sV', 'minor_specialization', 'elective'],
	['cTVS2', 'university_wide', 'physical_education'],
	['cVB', 'university_wide', 'elective'],
	['cVD', 'university_wide', 'elective'],
	['cVM', 'university_wide', 'elective'],
	['cVOR', 'university_wide', 'beyond_scope'],
	['cZEXCB', 'university_wide', 'exchange_program'],
	['cZEXCN', 'university_wide', 'exchange_program'],
	['cEXC', 'university_wide', 'prohibited']
])('reads the group code %s', (code, group, category) => {
	expect(parseGroupCode(code)).toEqual({ group, category })
})
