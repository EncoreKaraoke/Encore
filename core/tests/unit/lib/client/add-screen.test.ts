// C-09 Add a screen's rules (§5, §7, §11): the plate's state, the screen that joined, the address, the box check
// and when the code is fetched again.
import { describe, expect, test } from 'bun:test';
import type { Check, Screen } from '$lib/contract';
import { baselineOf, joinBad, newScreenOf, plateState, refetchInMs, shownAddress } from '$lib/client/room/add-screen';

const screen = (id: string, over: Partial<Screen> = {}): Screen => ({
	id,
	name: null,
	main: false,
	shows: 'board' as Screen['shows'],
	sync: 'ok',
	status: 'ok',
	joinedAt: '2026-12-05T22:40:00Z',
	...over
});
const invite = { code: 'TV-2', url: 'http://encore.local/tv?room=PINE42', expiresAt: '2026-12-05T22:50:00Z' };

describe('plateState', () => {
	test('a joined screen wins over everything; then copied; then no invite; then the box problem', () => {
		const joined = screen('s2', { name: 'Kitchen tablet' });
		expect(plateState({ invite, joined, copied: true, joinBad: true })).toBe('success');
		expect(plateState({ invite, joined: null, copied: true, joinBad: true })).toBe('copied');
		expect(plateState({ invite: null, joined: null, copied: false, joinBad: true })).toBe('loading');
		expect(plateState({ invite, joined: null, copied: false, joinBad: true })).toBe('error');
		expect(plateState({ invite, joined: null, copied: false, joinBad: false })).toBe('default');
	});
});

describe('newScreenOf', () => {
	test('any screen that was not there when the sheet opened; a removed one never counts', () => {
		const before = new Set(['tv']);
		expect(newScreenOf(before, [screen('tv', { main: true })])).toBeNull();
		expect(newScreenOf(before, [screen('tv'), screen('s9', { status: 'removed' })])).toBeNull();
		expect(newScreenOf(before, [screen('tv'), screen('s2', { name: 'Kitchen tablet' })])?.name).toBe('Kitchen tablet');
	});

	test('#3031: a screen a room update adds counts; a whole new snapshot is the new baseline, not a join', () => {
		const opened = baselineOf(null, 1, []);
		// A room update (`room.patch { screens }`) leaves the snapshot count alone: the new screen is the one that joined.
		const patched = baselineOf(opened, 1, [screen('kit')]);
		expect(patched).toBe(opened);
		expect(newScreenOf(patched.ids, [screen('kit')])?.id).toBe('kit');
		// A whole snapshot (a resync, another room) brings its screens with it: none of them just joined.
		const resynced = baselineOf(opened, 2, [screen('tv'), screen('kit')]);
		expect(newScreenOf(resynced.ids, [screen('tv'), screen('kit')])).toBeNull();
		expect(newScreenOf(resynced.ids, [screen('tv'), screen('kit'), screen('s3')])?.id).toBe('s3');
	});
});

test('the address drops the scheme, as a person would type it (#1791)', () => {
	expect(shownAddress('http://encore.local/tv?room=PINE42')).toBe('encore.local/tv?room=PINE42');
	expect(shownAddress('https://192.168.1.20:3000/tv')).toBe('192.168.1.20:3000/tv');
});

test('D-13: only a join check that is not ready (or needs someone) is the box problem', () => {
	const check = (state: Check['state']) => ({ id: 'join', state }) as Check;
	expect(joinBad([check('ready')])).toBe(false);
	expect(joinBad([check('checking')])).toBe(false);
	expect(joinBad([check('not-ready')])).toBe(true);
	expect(joinBad([check('needs-you')])).toBe(true);
	expect(joinBad([{ id: 'tv', state: 'not-ready' } as Check])).toBe(false);
});

test('§11: the code is fetched again when it expires; a past or bad time is now', () => {
	const now = Date.parse('2026-12-05T22:45:00Z');
	expect(refetchInMs(invite, now)).toBe(5 * 60_000);
	expect(refetchInMs({ ...invite, expiresAt: '2026-12-05T22:40:00Z' }, now)).toBe(0);
	expect(refetchInMs({ ...invite, expiresAt: 'soon' }, now)).toBe(0);
});
