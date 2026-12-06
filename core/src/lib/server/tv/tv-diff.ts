// One TV screen's snapshot to the next, as D-21's TV deltas with D-47's additions. Pure. Relative imports only:
// server.ts reaches this.

import type { TvDelta, TvSnapshot } from '../../contract/state';
import { jumped } from '../realtime/playhead-jump';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
// As `playback` on the phones' channel: the playhead's own ticks move no delta; a seek does (`jumped`).
const stage = (n: TvSnapshot['now']) => n && { ...n, positionSec: 0, positionAt: '' };
const roomOf = (s: TvSnapshot) => ({ ...s.room, settings: null });

/** The parts with a delta of their own; every other part goes in `tv.patch`. */
const OWN = new Set<keyof TvSnapshot>([
	'scene',
	'scenePayload',
	'screen',
	'line',
	'nextUp',
	'here',
	'now',
	'notices',
	'ideas',
	'ticker',
	'featuredCrate',
	'cheers',
	'extras'
]);
const NO_CHEERS = { people: 0, cheering: [], recent: [] };

export function diffTv(prev: TvSnapshot, next: TvSnapshot): TvDelta[] {
	const d: TvDelta[] = [];
	// The screen's own state goes whole (D-47), first: a `removed` screen reads T-15 before anything else.
	if (!same(prev.screen, next.screen)) d.push({ type: 'tv.status', screen: next.screen });
	if (prev.scene !== next.scene || !same(prev.scenePayload, next.scenePayload))
		d.push({ type: 'tv.scene', scene: next.scene, payload: next.scenePayload });
	if (!same(prev.line, next.line) || !same(prev.nextUp, next.nextUp))
		d.push({ type: 'tv.line', line: next.line, nextUp: next.nextUp });
	if (!same(prev.here, next.here)) d.push({ type: 'tv.here', here: next.here });
	// Ahead of `tv.now`, which flushes the batch at once: a cheer goes with the `tv.patch` that names its person.
	if (!same(prev.cheers, next.cheers)) d.push({ type: 'cheers', ...(next.cheers ?? NO_CHEERS) });
	if (!same(stage(prev.now), stage(next.now)) || jumped(prev.now, next.now)) d.push({ type: 'tv.now', now: next.now });
	if (!same(prev.notices, next.notices)) d.push({ type: 'tv.notice', notices: next.notices });
	// Only the parts that moved; a featured crate that went away is `null`.
	const ideas = {
		...(!same(prev.ideas, next.ideas) && { ideas: next.ideas }),
		...(!same(prev.ticker, next.ticker) && { ticker: next.ticker }),
		...(!same(prev.featuredCrate, next.featuredCrate) && { featuredCrate: next.featuredCrate ?? null })
	};
	if (Object.keys(ideas).length) d.push({ type: 'tv.ideas', ...ideas });
	// The TV look reaches the TV as the phones hear it (D-44); a settings change alone moves no `tv.patch`.
	if (!same(prev.room.settings, next.room.settings))
		d.push({ type: 'room.patch', patch: { settings: next.room.settings } });
	// D-48: the screen's effective extras, whole, so an extra loads or leaves within one delta.
	if (!same(prev.extras, next.extras)) d.push({ type: 'tv.extras', extras: next.extras });

	const patch: Partial<TvSnapshot> = {};
	const drop: (keyof TvSnapshot)[] = [];
	const keys = new Set([...Object.keys(prev), ...Object.keys(next)] as (keyof TvSnapshot)[]);
	for (const k of keys) {
		if (k === 'room') {
			if (!same(roomOf(prev), roomOf(next))) patch.room = next.room;
			continue;
		}
		if (OWN.has(k) || same(prev[k], next[k])) continue;
		if (next[k] === undefined) drop.push(k);
		else Object.assign(patch, { [k]: next[k] });
	}
	// First: `people` names the rows the line, here and stage deltas point at.
	if (Object.keys(patch).length || drop.length)
		d.unshift({ type: 'tv.patch', patch, ...(drop.length ? { drop } : {}) });
	return d;
}
