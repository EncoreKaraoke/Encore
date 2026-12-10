// TvApp's status lines (#4756, #4835, #4838): visually hidden polite regions, mounted all along so only their text changes,
// since a region mounted with its words isn't reliably read.
import { untrack } from 'svelte';
import type { TvNoticeView } from '$lib/party/types';
import { onFrame } from '../frame';

/**
 * A status line's words. Each new `event` clears them and says `text` on the next frame, so a second event with the
 * same sentence is read again; a change of words within one event (a rename) changes them in place. Call it while a
 * component initialises.
 */
export function statusLine(event: () => string, text: () => string): { readonly text: string } {
	let said = $state('');
	$effect(() => {
		void event();
		said = '';
		if (untrack(text)) return onFrame(() => (said = untrack(text)), { once: true });
	});
	$effect(() => {
		const words = text();
		if (words && untrack(() => said)) said = words;
	});
	return {
		get text() {
			return said;
		}
	};
}

/**
 * The room notice the screen shows now, as RoomNotice (row mode) or TopBand (top mode) shows it, after each screen's
 * own filters (DL-BLD-89), so the status line says only what is on screen. Raw, so the teardown's `===` sees the
 * object it was told, not a proxy of it.
 */
class Shown {
	current = $state.raw<TvNoticeView | null>(null);
}
export const shownNotice = new Shown();

/**
 * What a screen says for itself (#4838, T-16): an event key and its words, said by TvApp's screen status line. The
 * screen picks what counts as a new event, so a 1 Hz countdown on screen is not one.
 */
class ScreenSays {
	current = $state.raw<{ event: string; text: string } | null>(null);
}
export const screenSays = new ScreenSays();

/** Told from an `$effect` by the screen; its teardown takes it back unless the screen has said something since. */
export function tellScreen(event: string, text: string): () => void {
	const said = { event, text };
	screenSays.current = said;
	return () => {
		if (screenSays.current === said) screenSays.current = null;
	};
}

/** Told from an `$effect` by whatever shows a notice; its teardown takes it back unless another has replaced it. */
export function tellShown(notice: TvNoticeView | null): (() => void) | undefined {
	if (!notice) return;
	shownNotice.current = notice;
	return () => {
		if (shownNotice.current === notice) shownNotice.current = null;
	};
}
