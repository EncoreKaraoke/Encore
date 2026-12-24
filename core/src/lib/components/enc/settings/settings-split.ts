// ENC-NGSET-013 (style guide §15): SettingsSplit's keyboard. ↑ ↓ move between the list's rows and controls
// (links, switches, a stepper's buttons, buttons), stopping at the ends.

/** Under this width the centre column shows one pane at a time. */
export const NARROW = '(width < 64em)';

const STOPS = 'a[href], button:not(:disabled), [role="switch"], input:not(:disabled)';

/** The stop `dir` away from `active` in `stops`, held at the ends; null when `active` isn't one of them. */
export function stepIn<T>(stops: readonly T[], active: T | null, dir: 1 | -1): T | null {
	const i = active === null ? -1 : stops.indexOf(active);
	if (i < 0) return null;
	return stops[Math.max(0, Math.min(stops.length - 1, i + dir))] ?? null;
}

/** Inputs whose arrows do nothing of their own, so ↑ ↓ may move on from them. */
const ARROWLESS = new Set(['checkbox', 'button', 'submit', 'reset', 'file', 'image', 'color']);

type Target = { tagName: string; getAttribute(name: string): string | null; isContentEditable?: boolean };

/** Whether the focused element uses ↑ ↓ itself: a text field (a row opened to edit), a select, a slider or a
 *  segmented control's radios. The list leaves those keys to it (#6169 review). */
export function ownsArrows(el: Target | null): boolean {
	if (!el) return false;
	if (el.isContentEditable || el.getAttribute('role') === 'radio') return true;
	const tag = el.tagName.toLowerCase();
	if (tag === 'textarea' || tag === 'select') return true;
	return tag === 'input' && !ARROWLESS.has((el.getAttribute('type') ?? 'text').toLowerCase());
}

/** The list's next stop from the focused element, among the ones on screen. */
export function listStep(root: HTMLElement | undefined, active: Element | null, dir: 1 | -1): HTMLElement | null {
	if (!root) return null;
	const stops = [...root.querySelectorAll<HTMLElement>(STOPS)].filter((el) => el.offsetParent !== null);
	return stepIn(stops, active as HTMLElement | null, dir);
}
