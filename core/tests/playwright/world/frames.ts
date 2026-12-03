// shortcut: old-UI shim for D-01, deleted with core/src/lib/ws/legacy-adapter.ts. A probe's raw socket hears the
// D-01 envelope; this unwraps it to today's events, as the adapter does for the app's own stores.

/** The connection's first frame: no epoch, so the server answers with a whole snapshot. */
export const HELLO = JSON.stringify({ t: 'hello' });

/** Today's events in one socket message: a snapshot's room body, a delta's events, or a frame not yet enveloped. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each probe types the events it reads
export function legacyEvents(raw: unknown): any[] {
	const f = JSON.parse(String(raw));
	if (f?.t === 'snapshot') return f.room?.legacy ?? [];
	if (f?.t === 'delta') return f.d ?? [];
	return f?.t ? [] : [f];
}
