// A-25's rows from D-48's catalogue and state: listed extras only, in order; the chip; an auto-off's plate lines.
import { test, expect } from 'bun:test';
import { TV_EXTRA_DEFS, withScreens } from '$lib/server/tv-extras';
import { extraRows } from '$lib/admin/tv-extras';
import { clockOf } from '$lib/admin/worker';
import { t } from '$lib/copy/en-admin';
import type { TvExtraState } from '$lib/contract';
import { SEP } from '$lib/copy/sep';

const k = t.admin.tvExtras;
const AT = '2026-12-05T21:42:00.000Z';
const NBSP = String.fromCharCode(0xa0);
const off = (key: TvExtraState['key']): TvExtraState => ({ key, enabled: false, status: 'off' });

test('a fresh box: five rows in catalogue order, every one Off with its own copy; music-video-bg is not a row', () => {
	const state = TV_EXTRA_DEFS.filter((d) => d.listed).map((d) => off(d.key));
	const rows = extraRows(withScreens({ defs: [...TV_EXTRA_DEFS], state }, []));
	expect(rows.map((r) => r.key)).toEqual([
		'beat-visualizer',
		'glow-flicker',
		'dense-cheers',
		'hype-meter',
		'phase-crossfade'
	]);
	// No chip: the switch already says off.
	for (const r of rows) expect([r.enabled, r.chip, r.autoOff]).toEqual([false, undefined, undefined]);
	expect(rows[0]).toMatchObject({
		label: 'Beat visualizer',
		what: 'The moving bars behind the lyrics.',
		fallback: 'one static bar, painted once',
		budget: `Costs up to 1 more layer and 6${NBSP}MB while it's on.`
	});
	// No sentence prints a raw key.
	expect(JSON.stringify(rows.map(({ key: _, ...r }) => r))).not.toMatch(/beat-visualizer|admin\.tvExtras/);
});

test('a budget names only its non-zero parts, each in the right number', () => {
	// The number and MB never part: a no-break space joins them.
	expect(k.budget(2, 2, 1)).toBe(`Costs up to 2 more layers, 2 animations and 1${NBSP}MB while it's on.`);
	expect(k.budget(1, 1, 0)).toBe("Costs up to 1 more layer and 1 animation while it's on.");
	expect(k.budget(0, 0, 8)).toBe(`Costs up to 8${NBSP}MB while it's on.`);
	expect(k.budget(0, 0, 0)).toBe('');
});

test('on has no chip; auto-off reads off with the warn chip and names the screen, or its id once it has gone', () => {
	const autoOff = { at: AT, screenId: 'tv-1', reason: 'fps' as const, medianFps: 40, longFrames: 0 };
	const state: TvExtraState[] = [
		{ key: 'beat-visualizer', enabled: true, status: 'on' },
		{ key: 'glow-flicker', enabled: true, status: 'auto-off', autoOff }
	];
	const box = withScreens({ defs: [...TV_EXTRA_DEFS], state }, [
		{ id: 'tv-1', name: 'Living room' },
		{ id: 'tv-2', name: 'Kitchen' }
	]);
	expect(box.screens).toEqual([{ id: 'tv-1', name: 'Living room' }]);
	expect(box.connected).toBe(2);
	const [beat, glow] = extraRows(box, 'en-GB');
	expect(beat).toMatchObject({ enabled: true });
	expect(beat!.chip).toBeUndefined();
	expect(glow).toMatchObject({
		enabled: false,
		chip: { kind: 'warn', text: 'Turned off automatically' },
		autoOff: { screen: 'Living room', line: `Living room${SEP}${glow!.autoOff!.time}` }
	});
	expect(extraRows(withScreens({ defs: [...TV_EXTRA_DEFS], state }, []))[1]!.autoOff!.screen).toBe('tv-1');
	// #4904: unplugged, it keeps the name it reported with.
	const kept = withScreens({ defs: [...TV_EXTRA_DEFS], state }, [], (id) =>
		id === 'tv-1' ? 'Living room' : undefined
	);
	expect(extraRows(kept)[1]!.autoOff!.screen).toBe('Living room');
});

test('A-25 §5: an on row\'s footnote adds "On since {time}."; off, auto-off and an on with no time keep the budget', () => {
	const autoOff = { at: AT, screenId: 'tv-1', reason: 'fps' as const, medianFps: 40, longFrames: 0 };
	const state: TvExtraState[] = [
		{ key: 'beat-visualizer', enabled: true, status: 'on', onSince: AT },
		{ key: 'glow-flicker', enabled: true, status: 'auto-off', autoOff, onSince: AT },
		{ key: 'dense-cheers', enabled: true, status: 'on' },
		off('hype-meter')
	];
	const [beat, glow, dense, hype] = extraRows(withScreens({ defs: [...TV_EXTRA_DEFS], state }, []), 'en-GB');
	expect(beat!.footnote).toBe(`${beat!.budget} On since ${clockOf(AT, 'en-GB')}.`);
	for (const r of [glow!, dense!, hype!]) expect(r.footnote).toBe(r.budget);
});
