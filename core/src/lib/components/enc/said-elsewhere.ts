// A disabled reason a banner on screen already says (ADM-SH-21's "Reconnecting…"): a Button or SettingsRow keeps it
// as its aria-describedby only, so the one fact isn't repeated beside every control (#4897).
import { getContext, setContext } from 'svelte';

/** The context key; exported for a test's `render(…, { context })`. */
export const KEY = Symbol('said-elsewhere');

/** Called by a layout whose banner says `reason()` while it is set. */
export function setSaidElsewhere(reason: () => string | undefined): void {
	setContext(KEY, reason);
}

/** At component init: whether a given reason is the one the banner already says. */
export function saidElsewhere(): (reason: string | undefined) => boolean {
	const banner = getContext<(() => string | undefined) | undefined>(KEY);
	return (reason) => Boolean(reason && banner && banner() === reason);
}
