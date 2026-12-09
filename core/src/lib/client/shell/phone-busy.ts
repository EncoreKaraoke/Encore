// #4133: whether a phone is in the middle of something a reload would lose. Pure, so it is tested without a page;
// build-reload.svelte.ts asks it before a phone moves to a new build.

/** A sheet up (on a history entry, or a held confirm or event sheet), or the singer typing in a field. */
export function phoneBusy(state: { sheet?: unknown }, held: boolean, active: Element | null): boolean {
	if (state.sheet || held) return true;
	const el = active as HTMLElement | null;
	return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}
