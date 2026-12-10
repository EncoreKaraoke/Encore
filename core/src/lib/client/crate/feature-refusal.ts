// H-10 §7: what a refused featured-crate put says, for featuring and for its Undo alike. Kept apart from `feature.ts`
// (which reads the party store) so the mapping has a unit test (#5094 review).

export type Refusal = 'locked' | 'gone' | 'needs3' | 'failed';

/** `locked`: the C-24 sheet; `gone`: deleted, or hidden since the sheet loaded (guests no longer see it either);
 *  `needs3`: any other 400, under 3 ready songs; `failed`: anything else. */
export function refusalOf(res: { code: string; detail?: Record<string, unknown> }): Refusal {
	if (res.code === 'locked') return 'locked';
	if (res.code === 'not_found' || (res.code === 'bad_request' && res.detail?.reason === 'hidden')) return 'gone';
	if (res.code === 'bad_request') return 'needs3';
	return 'failed';
}
