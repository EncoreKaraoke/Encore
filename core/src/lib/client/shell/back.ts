// Back's question (G-02 §3, G-06/G-07 §6, AR-42): is the entry before this one the app's own (#4917)? SvelteKit numbers
// its entries in `history.state`: a document loaded fresh starts at Date.now(), and each in-app push is one more. So a
// tab's fresh entry into the app is noted, and only an entry past it has one of the app's own before it. Unsure reads
// as no, so Back then goes to the screen's parent in this entry's place, never out of the app.
import type { AfterNavigate } from '@sveltejs/kit';

const KEY = 'encore:first-entry';
const index = (): number => Number((history.state as Record<string, unknown> | null)?.['sveltekit:history']);

/** For a phone layout's `afterNavigate`: a fresh load (not a reload or a return) makes this entry the tab's first. */
export function noteEntry(nav: Pick<AfterNavigate, 'type'>): void {
	if (nav.type !== 'enter') return;
	try {
		const how = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
		if ((how === 'reload' || how === 'back_forward') && sessionStorage.getItem(KEY)) return;
		sessionStorage.setItem(KEY, String(index()));
	} catch {
		// No storage (a locked-down browser): nothing is noted, and Back goes to the parent.
	}
}

/** AR-31: a room page Back or Forward brought back as its own document comes from the browser's cache, the guard's
 *  answer from before (a phone removed since saw the room, QA-11). For the layout's `afterNavigate` and `pageshow`:
 *  whether to ask the guard again. Offline there is no one to ask, and the kept page stands. */
export function cameBack(nav: Pick<AfterNavigate, 'type'> | PageTransitionEvent): boolean {
	if (!navigator.onLine) return false;
	if ('persisted' in nav) return nav.persisted;
	if (nav.type !== 'enter') return false;
	const how = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
	return how === 'back_forward';
}

/** Whether `history.back()` stays in the app. */
export function hasAppEntryBefore(): boolean {
	let first: number;
	try {
		first = Number(sessionStorage.getItem(KEY) ?? NaN);
	} catch {
		return false;
	}
	const now = index();
	return Number.isFinite(first) && Number.isFinite(now) && now > first;
}
