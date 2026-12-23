// #5266 (T-09 §8, TVS-28b, AT-4): with the phase-crossfade extra, a room notice that arrives during the fade is held
// until it ends, then shows for its whole 5 s; bands and notices from before the fade are left alone.
import { expect, test } from 'bun:test';
import { catchInFade, heldThroughFade, noticeAt, noticeViews, type Fade } from '$lib/tv/notices/queue';
import type { TvNotice, TvSnapshot } from '$lib/contract';

const T0 = Date.parse('2026-12-10T22:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const notice = (id: string, at: number, key: TvNotice['key'] = 'notice.join'): TvNotice => ({
	id,
	key,
	at: iso(at),
	expiresAt: iso(at + 5_000)
});
const snap = (notices: TvNotice[]) => ({ notices }) as unknown as TvSnapshot;
const shown = (tv: TvSnapshot, now: number) => noticeAt(noticeViews(tv.notices, {}), now)?.notice.id ?? null;

test('a notice 2 s into the fade waits for it, then shows its whole 5 s from the fade end', () => {
	const before = notice('before', T0 - 1_000);
	const late = notice('late', T0 + 2_000);
	const skip = notice('skip', T0 + 2_000, 'notice.skip');
	let fade: Fade = { from: T0, to: null, held: [] };
	fade = catchInFade(fade, [skip, late, before]);
	expect(fade.held.map((n) => n.id)).toEqual(['late']);
	// The server drops `late` at its own expiry, 7 s into the fade: the TV's copy still shows after it.
	const during = heldThroughFade(snap([skip, late, before]), fade);
	expect(during.notices.map((n) => n.id)).toEqual(['skip', 'before']);
	expect(shown(during, T0 + 2_100)).toBe('before');
	fade = { ...fade, to: T0 + 8_000 };
	const after = heldThroughFade(snap([]), fade);
	expect(shown(after, T0 + 8_000)).toBe('late');
	expect(shown(after, T0 + 12_999)).toBe('late');
	expect(shown(after, T0 + 13_000)).toBeNull();
});

test("#6072: T-03's splash (a hold from the start of time) keeps the notice already up, then gives it its 5 s", () => {
	const up = notice('up', T0 - 1_000);
	let fade: Fade = { from: -Infinity, to: null, held: [] };
	fade = catchInFade(fade, [up]);
	// It would expire 4 s into the 8 s splash.
	expect(shown(heldThroughFade(snap([up]), fade), T0 + 100)).toBeNull();
	fade = { ...fade, to: T0 + 8_000 };
	const after = heldThroughFade(snap([]), fade);
	expect(shown(after, T0 + 8_000)).toBe('up');
	expect(shown(after, T0 + 12_999)).toBe('up');
	expect(shown(after, T0 + 13_000)).toBeNull();
});

test('nothing held: the snapshot comes back as it was', () => {
	const tv = snap([notice('a', T0)]);
	expect(heldThroughFade(tv, null)).toBe(tv);
	expect(heldThroughFade(tv, { from: T0 + 1, to: null, held: [] })).toBe(tv);
	const ended: Fade = { from: T0, to: T0 + 8_000, held: [] };
	expect(catchInFade(ended, [notice('b', T0 + 9_000)])).toBe(ended);
});
