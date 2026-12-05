// #996, one phone one singer: every tab of this browser hears when the session changes (a join, a leave), so a tab
// left on a join screen, or on a joined page, catches up at once. The old phone's store and the join screens share it.

export const SESSION_CHANNEL = 'encore-session';

/** Tell this browser's other tabs the session changed. */
export function announceSession(): void {
	if (typeof BroadcastChannel === 'undefined') return;
	const channel = new BroadcastChannel(SESSION_CHANNEL);
	channel.postMessage('changed');
	channel.close();
}

/** Run `fn` when another tab says the session changed. Returns a disposer. */
export function onSessionChange(fn: () => void): () => void {
	if (typeof BroadcastChannel === 'undefined') return () => {};
	const channel = new BroadcastChannel(SESSION_CHANNEL);
	channel.onmessage = fn;
	return () => channel.close();
}
