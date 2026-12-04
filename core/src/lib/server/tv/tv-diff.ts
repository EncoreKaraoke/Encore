// One TV screen's snapshot to the next, as D-21's TV deltas. Pure. Relative imports only: server.ts reaches this.

import type { TvDelta, TvSnapshot } from '../../contract/state';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
// As `playback` on the phones' channel: the playhead's own ticks move no delta.
const stage = (n: TvSnapshot['now']) => n && { ...n, positionSec: 0, positionAt: '' };

/** The parts with a delta of their own; every other part goes in `tv.patch`. */
const OWN = new Set<keyof TvSnapshot>(['scene', 'line', 'nextUp', 'here', 'now', 'notices', 'ideas']);

export function diffTv(prev: TvSnapshot, next: TvSnapshot): TvDelta[] {
	const d: TvDelta[] = [];
	if (prev.scene !== next.scene) d.push({ type: 'tv.scene', scene: next.scene });
	if (!same(prev.line, next.line) || !same(prev.nextUp, next.nextUp))
		d.push({ type: 'tv.line', line: next.line, nextUp: next.nextUp });
	if (!same(prev.here, next.here)) d.push({ type: 'tv.here', here: next.here });
	if (!same(stage(prev.now), stage(next.now))) d.push({ type: 'tv.now', now: next.now });
	if (!same(prev.notices, next.notices)) d.push({ type: 'tv.notice', notices: next.notices });
	if (!same(prev.ideas, next.ideas)) d.push({ type: 'tv.ideas', ideas: next.ideas });

	const patch: Partial<TvSnapshot> = {};
	const drop: (keyof TvSnapshot)[] = [];
	const keys = new Set([...Object.keys(prev), ...Object.keys(next)] as (keyof TvSnapshot)[]);
	for (const k of keys) {
		if (OWN.has(k) || same(prev[k], next[k])) continue;
		if (next[k] === undefined) drop.push(k);
		else Object.assign(patch, { [k]: next[k] });
	}
	// First: `people` names the rows the line, here and stage deltas point at.
	if (Object.keys(patch).length || drop.length)
		d.unshift({ type: 'tv.patch', patch, ...(drop.length ? { drop } : {}) });
	return d;
}
