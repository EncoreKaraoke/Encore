// C-08 §5: each screen card's tag and fix strip, and a screen's name before it has one.
import { describe, expect, test } from 'bun:test';
import type { Screen } from '$lib/contract';
import { SHOWS, cardOf, nameOf, showsLabel } from '$lib/client/room/screens';

const at = '2026-12-05T20:00:00Z';
const tv: Screen = {
	id: 'tv',
	name: 'Living room TV',
	main: true,
	shows: 'all',
	sync: 'ok',
	status: 'ok',
	joinedAt: at
};
const kit: Screen = { id: 'kit', name: null, main: false, shows: 'board', sync: 'ok', status: 'ok', joinedAt: at };
const ctx = { tv: 'ok' as const, tvCheck: 'ready' as const, addr: 'encore.local', fixing: false };

describe('cardOf', () => {
	test('in sync: the ok tag, no strip', () => {
		expect(cardOf(tv, ctx)).toEqual({ tag: { variant: 'ok', icon: 'check', label: 'In sync' }, fix: null });
	});
	test('behind: Out of sync and Fix, the drift to one decimal', () => {
		const c = cardOf({ ...kit, sync: 'behind', behindSec: 0.8 }, ctx);
		expect(c.tag.label).toBe('Out of sync');
		expect(c.fix).toEqual({
			kind: 'fix',
			line: '0.8 s behind the TV',
			label: 'Fix'
		});
	});
	test('Syncing… while this phone fixes or the server says so, with no strip (a second Fix is ignored)', () => {
		for (const c of [
			cardOf({ ...kit, sync: 'behind', behindSec: 1 }, { ...ctx, fixing: true }),
			cardOf({ ...kit, sync: 'syncing' }, ctx)
		])
			expect(c).toEqual({ tag: { variant: 'info', label: 'Syncing…' }, fix: null });
	});
	test('the TV dropped (its row or the seat): Reconnecting with Reload the TV', () => {
		for (const c of [cardOf({ ...tv, status: 'reconnecting' }, ctx), cardOf(tv, { ...ctx, tv: 'reconnecting' })]) {
			expect(c.tag).toMatchObject({ variant: 'warn', label: 'Reconnecting' });
			expect(c.fix).toMatchObject({ kind: 'reload', label: 'Reload the TV' });
		}
	});
	test('the TV never connected: Not connected with Pair the TV and the address', () => {
		const c = cardOf(tv, { ...ctx, tvCheck: 'not-ready' });
		expect(c.tag).toMatchObject({ variant: 'no', label: 'Not connected' });
		expect(c.fix).toEqual({
			kind: 'pair',
			line: 'Open encore.local/tv on the TV. It shows a 4-digit code to type here.',
			label: 'Pair the TV'
		});
	});
	test('another screen dropped: its tag only', () => {
		expect(cardOf({ ...kit, status: 'reconnecting' }, ctx).fix).toBeNull();
		expect(cardOf({ ...kit, status: 'not-connected' }, ctx).tag.label).toBe('Not connected');
	});
});

describe('nameOf / showsLabel', () => {
	test('a name, or Screen {n} by its place in the list', () => {
		expect(nameOf(tv, [tv, kit])).toBe('Living room TV');
		expect(nameOf(kit, [tv, kit])).toBe('Screen 2');
	});
	test('the three layouts', () => {
		expect(['all', 'board', 'words'].map((s) => showsLabel(s as Screen['shows']))).toEqual([
			'Lyrics and line',
			'Up next board',
			'Lyrics'
		]);
	});
	test("ENC-NGSET-005: Show's segments, the spec's two first, the board short", () => {
		expect(SHOWS.map((s) => showsLabel(s, true))).toEqual(['Lyrics and line', 'Lyrics', 'Up next']);
	});
});
