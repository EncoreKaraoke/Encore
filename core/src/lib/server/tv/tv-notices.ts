// The TV's notices, held by the server (D-21, R23) so a reload inside a notice's 5 s shows it again (TV-44). Relative
// imports only: server.ts reaches this.

import type { RoomNotice } from '../../contract/socket';
import type { TvNotice } from '../../contract/state';

export const TV_NOTICE_MS = 5_000;

export function createTvNotices(now: () => number) {
	let held: TvNotice[] = [];
	let seq = 0;
	const live = () => (held = held.filter((n) => Date.parse(n.expiresAt) > now()));
	return {
		/** A room action, or T-06's `fail.tv` (D-11), which the TV alone is sent. */
		add(n: Omit<RoomNotice, 'key' | 'at'> & { key: TvNotice['key']; at?: string }): void {
			const at = now();
			const notice: TvNotice = {
				id: `n${++seq}`,
				key: n.key,
				by: n.by,
				...(n.what !== undefined ? { what: n.what } : {}),
				...(n.name !== undefined ? { name: n.name } : {}),
				at: new Date(at).toISOString(),
				expiresAt: new Date(at + TV_NOTICE_MS).toISOString()
			};
			held = [notice, ...live()];
		},
		/** An action taken back (a skip's Undo): its notice leaves at once. Only the last skip can be undone. */
		drop(key: TvNotice['key']): void {
			held = live().filter((n) => n.key !== key);
		},
		/** Newest first, the expired left out. */
		live
	};
}
