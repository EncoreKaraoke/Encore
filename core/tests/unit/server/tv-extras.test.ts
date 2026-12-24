// D-48: the TV extras catalogue, the box's switches on a real `global_settings` row, and each screen's auto-off.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { TV_EXTRA_DEFS, TvExtras, isListed } from '$lib/server/tv-extras';
import type { TvExtraKey } from '$lib/contract';

const T0 = 1_700_000_000_000;
const LISTED: TvExtraKey[] = ['beat-visualizer', 'glow-flicker', 'phase-crossfade'];
const fps = { reason: 'fps' as const, medianFps: 41, longFrames: 0 };

function box() {
	const settings = new SettingsRepository(migratedDb());
	return { settings, extras: new TvExtras(settings) };
}

// PH-06 (no extra on by default) is held by the graduation check (scripts/extras-graduation.mjs), not here: a
// graduation PR flips one `default` and changes nothing else, these tests included.
test('the catalogue: six keys in order; dense-cheers, hype-meter (#6055) and music-video-bg unlisted', () => {
	expect(TV_EXTRA_DEFS.map((d) => d.key)).toEqual([
		'beat-visualizer',
		'glow-flicker',
		'dense-cheers',
		'hype-meter',
		'phase-crossfade',
		'music-video-bg'
	]);
	expect(TV_EXTRA_DEFS.every((d) => typeof d.default === 'boolean')).toBe(true);
	expect(TV_EXTRA_DEFS.filter((d) => d.listed).map((d) => d.key)).toEqual(LISTED);
	expect(TV_EXTRA_DEFS.find((d) => d.key === 'beat-visualizer')).toMatchObject({
		label: 'admin.tvExtras.key.beatVisualizer.label',
		description: 'admin.tvExtras.key.beatVisualizer.what',
		fallback: 'admin.tvExtras.key.beatVisualizer.fallback',
		budget: { maxLayers: 1, maxAnimations: 0, frameMsP95: 16, heapMb: 6 }
	});
	expect(isListed('music-video-bg')).toBe(false);
	expect(isListed('dense-cheers')).toBe(false);
	expect(isListed('hype-meter')).toBe(false);
	expect(isListed('nope')).toBe(false);
	expect(isListed('glow-flicker')).toBe(true);
});

test('a fresh box reads every listed extra at its default, and never lists music-video-bg', () => {
	const { extras } = box();
	const on = (key: TvExtraKey) => TV_EXTRA_DEFS.find((d) => d.key === key)!.default;
	expect(extras.state()).toEqual(LISTED.map((key) => ({ key, enabled: on(key), status: on(key) ? 'on' : 'off' })));
	expect(extras.effectiveFor('tv-1')).toEqual(Object.fromEntries(LISTED.map((k) => [k, on(k)])));
});

test("TV-67: a graduated extra (default on) is on until the admin switches it off; the admin's switch wins", () => {
	const settings = new SettingsRepository(migratedDb());
	const off = TV_EXTRA_DEFS.map((d) => ({ ...d, default: false }));
	const defs = off.map((d) => (d.key === 'beat-visualizer' ? { ...d, default: true } : d));
	const extras = new TvExtras(settings, defs);
	expect(extras.state()[0]).toEqual({ key: 'beat-visualizer', enabled: true, status: 'on' });
	const rest = extras.state().slice(1);
	expect(rest.every((s) => !s.enabled)).toBe(true);
	extras.set('beat-visualizer', false);
	expect(extras.state()[0]).toEqual({ key: 'beat-visualizer', enabled: false, status: 'off' });
	expect(new TvExtras(settings, off).state()[0]!.enabled).toBe(false);
	expect(new TvExtras(settings, defs).state()[0]!.enabled).toBe(false);
});

test('the switch: on is `on`, off is `off`, each stored on the row and bumping rev', () => {
	const { settings, extras } = box();
	const rev = extras.rev;
	const since = new Date(T0).toISOString();
	expect(extras.set('glow-flicker', true, T0)).toEqual({
		key: 'glow-flicker',
		enabled: true,
		status: 'on',
		onSince: since
	});
	expect(new TvExtras(settings).state().find((s) => s.key === 'glow-flicker')).toMatchObject({
		status: 'on',
		onSince: since
	});
	expect(extras.set('glow-flicker', false)).toEqual({ key: 'glow-flicker', enabled: false, status: 'off' });
	expect(extras.rev).toBe(rev + 2);
});

test('A-25 §5 "On since": each switch on keeps its own time; a stored on with none reads without one', () => {
	const { settings, extras } = box();
	extras.set('glow-flicker', true, T0);
	// Turn it back on after an auto-off is a new on.
	extras.reportOff('tv-1', { key: 'glow-flicker', ...fps }, T0 + 1);
	expect(extras.state().find((s) => s.key === 'glow-flicker')?.onSince).toBe(new Date(T0).toISOString());
	expect(extras.set('glow-flicker', true, T0 + 60_000).onSince).toBe(new Date(T0 + 60_000).toISOString());
	// On again while already on (an Undo of an off that never landed) is the admin's latest switch on (#5030).
	expect(extras.set('glow-flicker', true, T0 + 120_000).onSince).toBe(new Date(T0 + 120_000).toISOString());
	// An on written before the box kept the time.
	settings.setBanColumn('tvExtras', JSON.stringify([{ key: 'beat-visualizer', enabled: true, status: 'on' }]));
	expect(extras.state().find((s) => s.key === 'beat-visualizer')).toEqual({
		key: 'beat-visualizer',
		enabled: true,
		status: 'on'
	});
});

test('auto-off: per screen, the first reporter named, idempotent; re-enabling or switching off clears it', () => {
	const { extras } = box();
	extras.set('phase-crossfade', true);
	expect(extras.reportOff('tv-1', { key: 'phase-crossfade', ...fps }, T0)).toBe(true);
	const s = extras.state().find((x) => x.key === 'phase-crossfade')!;
	expect(s).toMatchObject({
		key: 'phase-crossfade',
		enabled: true,
		status: 'auto-off',
		autoOff: { at: new Date(T0).toISOString(), screenId: 'tv-1', reason: 'fps', medianFps: 41, longFrames: 0 }
	});
	// That screen falls back; another screen that copes keeps it.
	expect(extras.effectiveFor('tv-1')['phase-crossfade']).toBe(false);
	expect(extras.effectiveFor('tv-2')['phase-crossfade']).toBe(true);
	// The same screen again: nothing new.
	expect(extras.reportOff('tv-1', { key: 'phase-crossfade', ...fps }, T0 + 1)).toBe(false);
	// A second screen turns it off for itself; the first reporter is still the one named.
	expect(
		extras.reportOff('tv-2', { key: 'phase-crossfade', reason: 'long-frames', medianFps: 58, longFrames: 2 }, T0 + 5)
	).toBe(true);
	expect(extras.effectiveFor('tv-2')['phase-crossfade']).toBe(false);
	expect(extras.state().find((x) => x.key === 'phase-crossfade')?.autoOff?.screenId).toBe('tv-1');
	// "Turn it back on to try again": on everywhere, nothing left to explain.
	expect(extras.set('phase-crossfade', true, T0 + 10)).toEqual({
		key: 'phase-crossfade',
		enabled: true,
		status: 'on',
		onSince: new Date(T0 + 10).toISOString()
	});
	expect(extras.effectiveFor('tv-1')['phase-crossfade']).toBe(true);
	expect(extras.effectiveFor('tv-2')['phase-crossfade']).toBe(true);
	extras.reportOff('tv-1', { key: 'phase-crossfade', ...fps }, T0);
	expect(extras.set('phase-crossfade', false)).toEqual({ key: 'phase-crossfade', enabled: false, status: 'off' });
});

test('a report for an extra the admin has off is ignored; a reloaded screen tries again', () => {
	const { extras } = box();
	// Off by name, whatever the catalogue's default (TV-67).
	extras.set('beat-visualizer', false);
	const rev = extras.rev;
	expect(extras.reportOff('tv-1', { key: 'beat-visualizer', ...fps }, T0)).toBe(false);
	expect(extras.rev).toBe(rev);
	extras.set('beat-visualizer', true);
	extras.reportOff('tv-1', { key: 'beat-visualizer', ...fps }, T0);
	extras.forgetScreen('tv-1');
	expect(extras.effectiveFor('tv-1')['beat-visualizer']).toBe(true);
});

test("#4904: a reload puts an auto-off row back to On, or passes it to a screen still off; the admin's Off stays", () => {
	const { extras } = box();
	const row = () => extras.state().find((x) => x.key === 'beat-visualizer')!;
	extras.set('beat-visualizer', true);
	extras.reportOff('tv-1', { key: 'beat-visualizer', ...fps }, T0, 'Living room');
	extras.reportOff('tv-2', { key: 'beat-visualizer', ...fps }, T0, 'Kitchen');
	expect(extras.nameOf('tv-1')).toBe('Living room');
	const rev = extras.rev;
	// tv-2 still has it off, so the row stays auto-off and names tv-2. A name nothing can show any more goes.
	expect(extras.forgetScreen('tv-1')).toBe(true);
	expect(row()).toMatchObject({ status: 'auto-off', autoOff: { screenId: 'tv-2' } });
	expect(extras.rev).toBeGreaterThan(rev);
	expect([extras.nameOf('tv-1'), extras.nameOf('tv-2')]).toEqual([undefined, 'Kitchen']);
	expect(extras.forgetScreen('tv-2')).toBe(true);
	expect(row()).toEqual({ key: 'beat-visualizer', enabled: true, status: 'on', onSince: expect.any(String) });
	expect(extras.nameOf('tv-2')).toBeUndefined();
	// A screen that named nothing changes nothing; an Off by hand is the stored switch, and a reload leaves it.
	expect(extras.forgetScreen('tv-3')).toBe(false);
	extras.set('beat-visualizer', false);
	extras.forgetScreen('tv-1');
	expect(row()).toEqual({ key: 'beat-visualizer', enabled: false, status: 'off' });
});

test('stored JSON: unknown keys are ignored on read and kept on write; music-video-bg never listed; bad JSON reads as the defaults', () => {
	const { settings, extras } = box();
	const atDefaults = () =>
		extras.state().every((s) => s.enabled === TV_EXTRA_DEFS.find((d) => d.key === s.key)!.default);
	settings.setBanColumn(
		'tvExtras',
		JSON.stringify([
			{ key: 'from-a-newer-build', enabled: true, status: 'on' },
			{ key: 'music-video-bg', enabled: true, status: 'on' }
		])
	);
	expect(extras.state().map((s) => s.key)).toEqual(LISTED);
	expect(atDefaults()).toBe(true);
	extras.set('phase-crossfade', true);
	const stored = JSON.parse(settings.getTvExtrasColumn()!) as { key: string }[];
	expect(stored.map((s) => s.key)).toEqual(['from-a-newer-build', 'music-video-bg', 'phase-crossfade']);
	settings.setBanColumn('tvExtras', '{not json');
	expect(atDefaults()).toBe(true);
});

test('the dev override (`?extras=`) is what that screen renders, whatever the box says', () => {
	const { extras } = box();
	expect(extras.effectiveFor('tv-1', { 'beat-visualizer': true })).toEqual({ 'beat-visualizer': true });
});

test('the baseline has global_settings.tv_extras, a nullable text column (03 §3)', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	const cols = sqlite.query('PRAGMA table_info(global_settings)').all() as {
		name: string;
		type: string;
		notnull: number;
	}[];
	const col = cols.find((c) => c.name === 'tv_extras');
	expect(col?.type.toLowerCase()).toBe('text');
	expect(col?.notnull).toBe(0);
});
