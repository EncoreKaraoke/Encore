// Which component set renders (02 C8, DL-BLD-03): a new screen's root layout calls useEncUi() beside its
// data-ui="enc" (DS-13), and a shared primitive reads isEncUi() to pick the Encore config. Phase 9 deletes both.
import { getContext, setContext } from 'svelte';

export const ENC_UI = Symbol('enc-ui');

/** @knipignore Called by the gallery's `.devsvelte` layout, which knip does not parse; the first real root layout to
 *  call it is the group 1 switch PR, #2000. */
export function useEncUi(): void {
	setContext(ENC_UI, true);
}

export function isEncUi(): boolean {
	return getContext<boolean | undefined>(ENC_UI) === true;
}
