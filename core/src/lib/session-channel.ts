// #996, one phone one singer: every tab of this browser hears when the session changes (a join, a leave), so a tab
// left on a join screen, or on a joined page, catches up at once. The phone shell's session.ts and the join screens
// share it.

import { uuid } from './uuid';

export const SESSION_CHANNEL = 'encore-session';

/** This tab's own mark: a channel's message reaches every OTHER channel object, this tab's listeners included, so a
 *  tab's own join would re-ask its guard and land on `/` before its `?next=` (#2966 review). */
const TAB = typeof crypto === 'undefined' ? String(Math.random()) : uuid();

/** Tell this browser's other tabs the session changed. */
export function announceSession(): void {
	if (typeof BroadcastChannel === 'undefined') return;
	const channel = new BroadcastChannel(SESSION_CHANNEL);
	channel.postMessage(TAB);
	channel.close();
}

/** Run `fn` when another tab says the session changed. Returns a disposer. */
export function onSessionChange(fn: () => void): () => void {
	if (typeof BroadcastChannel === 'undefined') return () => {};
	const channel = new BroadcastChannel(SESSION_CHANNEL);
	channel.onmessage = (e: MessageEvent) => void (e.data !== TAB && fn());
	return () => channel.close();
}
