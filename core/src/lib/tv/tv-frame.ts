// #5463: what a server frame asks of the TV page beside the deltas its store applies (tv-socket.ts). Plain TS, so the
// unit suite reads it without a page.
import { isReloadOrder } from './reload-order';
import type { Relayed } from './stage/followClock';
import type { TvClock } from './copy-clock';
import type { ServerFrame } from '$lib/party/types';

export interface FrameHooks {
	/** The server's `tv:chime`: a second test tone while T-08 shows. */
	onChime: () => void;
	/** The seated TV's playhead, relayed to this copy. Not state: only the copies' checks read it. */
	onClock: (r: Relayed) => void;
	/** #4610: the host's Reload, sent to this screen alone. */
	onReload: (order: ServerFrame) => void;
	/** `tv:pong`: core's wall clock (its deadlines') and its monotonic one (`tv:clock`'s). */
	onPong: (t0: number, wallAt: number, serverAt: number | undefined) => void;
	now: () => number;
}

/** One frame's side effects: the Reload alone, else a chime, a pong and a relayed clock. */
export function tvFrame(f: ServerFrame, h: FrameHooks): void {
	if (isReloadOrder(f)) return h.onReload(f);
	const e = f as { type?: string; t0?: number; wallAt?: number; serverAt?: number } & Partial<TvClock>;
	// The server's `tv:chime` comes before the scene: the first test plays on entry, a second one here.
	if (e.type === 'tv:chime') h.onChime();
	if (e.type === 'tv:pong' && e.t0 !== undefined && e.wallAt !== undefined) h.onPong(e.t0, e.wallAt, e.serverAt);
	if (e.type === 'tv:clock' && e.entryId && e.positionSec !== undefined && e.serverAt !== undefined)
		h.onClock({ clock: { entryId: e.entryId, positionSec: e.positionSec, serverAt: e.serverAt }, at: h.now() });
}
