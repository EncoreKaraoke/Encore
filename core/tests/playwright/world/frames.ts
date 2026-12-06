// shortcut: old-UI shim for D-01, deleted with the frames' `legacy` field (src/lib/ws/legacy-frame.ts). A probe's raw
// socket hears the D-01 envelope; this unwraps it to today's events, as the old stores did before #2177.
import type { Delta, TvScreenState } from '$lib/contract';

/** The connection's first frame: no epoch, so the server answers with a whole snapshot. */
export const HELLO = JSON.stringify({ t: 'hello' });

/**
 * Today's events in one socket message: a snapshot's or delta's top-level `legacy` array (never a delta's `d`, which
 * holds new-style deltas), nothing for another enveloped frame, or the frame itself when it is not yet enveloped.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each probe types the events it reads
export function legacyEvents(raw: unknown): any[] {
	const f = JSON.parse(String(raw));
	if (f?.t === 'snapshot' || f?.t === 'delta') return f.legacy ?? [];
	return f?.t ? [] : [f];
}

/** A TV socket's own screen in one message, as the new TV reads it: a snapshot's `room.screen`, or the last
 *  `tv.status` delta's. Undefined when the message says nothing about it. */
export function tvScreenIn(raw: unknown): TvScreenState | undefined {
	const f = typeof raw === 'string' ? JSON.parse(raw) : raw;
	if (f?.t === 'snapshot') return f.room?.screen;
	if (f?.t !== 'delta') return undefined;
	const d = (f.d as Delta[]).findLast((x) => x.type === 'tv.status' && 'screen' in x);
	return d && 'screen' in d ? d.screen : undefined;
}

/** The seat, as TvApp reads it: the main stage, not a copy. */
export const isSeat = (s: TvScreenState | undefined): boolean => s?.role === 'main' && !s.copy;
