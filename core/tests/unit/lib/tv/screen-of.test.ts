import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { MOMENTS } from '$lib/server/dev/fixture-registry';
import { buildTvSnapshot } from '$lib/server/tv/tv-snapshot';
import { OFFLINE_SCREEN_MS, quietToReload, screenOf, type TvLocal, type TvScreenId } from '$lib/tv/screen-of';
import { at } from '$test';

// ENC-TVF-002 (SHARED TVS-06, QA-15): which T- screen the new TV shows, at every fixture moment and in the table's
// order: offline (not mid-song), shut out, blocked sound, a copy's role, then the scene.

const tv = (moment: string): TvSnapshot =>
	buildTvSnapshot(
		JSON.parse(readFileSync(join(at('tests/fixtures/party'), `${moment}.json`), 'utf8')).snapshot as RoomSnapshot,
		{
			now: Date.parse('2026-12-05T22:41:00Z'),
			screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
			joinOrigin: 'http://192.168.1.20:3000',
			typed: (o) => o,
			stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: `/media/${songId}.json` })
		}
	);
const ok: TvLocal = { offlineMs: 0, audio: 'ok' };
const SCENES: Record<TvSnapshot['scene'], TvScreenId> = {
	attract: 'T-01',
	waiting: 'T-01',
	lobby: 'T-02',
	intro: 'T-03',
	singing: 'T-04',
	making: 'T-05',
	'tap-for-sound': 'T-07',
	test: 'T-08',
	phase: 'T-09',
	featured: 'T-10',
	'so-far': 'T-11',
	finale: 'T-12'
};

test('TVS-06: at every fixture moment the screen is its scene’s', () => {
	for (const m of MOMENTS) {
		const s = tv(m);
		expect(screenOf(s, ok), `${m} (${s.scene})`).toBe(SCENES[s.scene]);
	}
	// The moments reach more than one screen, so the table is really read.
	expect(new Set(MOMENTS.map((m) => screenOf(tv(m), ok))).size).toBeGreaterThan(2);
});

test('TVS-06: offline past 3 s is T-16 unless a song plays or Between is up; then shut out, blocked sound, board, words', () => {
	const lobby = { ...tv('arrive'), scene: 'lobby' as const, now: null };
	const off = { offlineMs: OFFLINE_SCREEN_MS + 1, audio: 'ok' as const };
	// #6052 (tv.md §1): Between keeps its screen offline, under the header's Reconnecting; T-01 still goes to T-16.
	expect(screenOf(lobby, off)).toBe('T-02');
	expect(screenOf({ ...lobby, scene: 'phase' }, off)).toBe('T-16');
	expect(screenOf({ ...lobby, scene: 'attract' }, { ...off, offlineMs: OFFLINE_SCREEN_MS })).toBe('T-01');
	expect(screenOf({ ...lobby, scene: 'attract' }, off)).toBe('T-16');
	const singing = tv('theo');
	expect(singing.now?.state).toBe('playing');
	expect(screenOf(singing, off)).toBe(SCENES[singing.scene]);
	// #4952: once this page's player has ended the song, the stale `playing` no longer holds T-16 off.
	expect(screenOf(singing, { ...off, ended: true })).toBe('T-16');
	// #4954 ruling 1: a copy has no sound of its own, so mid-song it shows T-16 after the 3 s too.
	const copies: TvSnapshot['screen'][] = [
		{ ...singing.screen, role: 'board' },
		{ ...singing.screen, role: 'words' },
		{ ...singing.screen, copy: true }
	];
	for (const screen of copies) expect(screenOf({ ...singing, screen }, off)).toBe('T-16');
	// Order: offline beats shut out, which beats blocked sound, which beats a copy's role.
	const removed = { ...lobby, screen: { ...lobby.screen, status: 'removed' as const } };
	expect(screenOf(removed, off)).toBe('T-16');
	expect(screenOf(removed, { offlineMs: 0, audio: 'blocked' })).toBe('T-15');
	expect(screenOf({ ...lobby, screen: { ...lobby.screen, status: 'too-many' } }, ok)).toBe('T-15');
	expect(screenOf(lobby, { offlineMs: 0, audio: 'blocked' })).toBe('T-07');
	const board = { ...lobby, screen: { ...lobby.screen, role: 'board' as const } };
	// A copy has no sound of its own to unblock.
	expect(screenOf(board, { offlineMs: 0, audio: 'blocked' })).toBe('T-13');
	expect(screenOf({ ...lobby, screen: { ...lobby.screen, role: 'words' } }, ok)).toBe('T-14');
});

test('#5263: OK pressed and the sound works, T-07 leaves before the server clears its flag, even offline', () => {
	const flagged = { ...tv('arrive'), scene: 'tap-for-sound' as const, now: null };
	expect(screenOf(flagged, { offlineMs: 0, audio: 'unknown' })).toBe('T-07');
	expect(screenOf(flagged, ok)).toBe('T-02');
	expect(screenOf({ ...flagged, room: { ...flagged.room, started: false } }, ok)).toBe('T-01');
	const singing = tv('theo');
	expect(screenOf({ ...singing, scene: 'tap-for-sound' }, { offlineMs: 1000, audio: 'ok' })).toBe('T-04');
	// #5352: a song still in its intro goes to T-03's count, never to the stage that would play it.
	const intro = { ...singing, scene: 'tap-for-sound' as const, now: { ...singing.now!, state: 'intro' as const } };
	expect(screenOf(intro, ok)).toBe('T-03');
});

test('#5361 (3): a paused song keeps its stage offline, as a playing one does; between songs T-16 shows', () => {
	const off = { offlineMs: OFFLINE_SCREEN_MS + 1, audio: 'ok' as const };
	const singing = tv('theo');
	const paused = { ...singing, now: { ...singing.now!, state: 'paused' as const } };
	expect(screenOf(paused, off)).toBe(SCENES[singing.scene]);
	expect(screenOf({ ...paused, now: { ...paused.now, state: 'intro' as const } }, off)).toBe('T-16');
});

test('#5361 nit 11: a browser TV reloaded on the finale shows the reel, not Tap for sound; it plays none', () => {
	const finale = { ...tv('late'), scene: 'finale' as const, now: null };
	expect(screenOf(finale, { offlineMs: 0, audio: 'blocked' })).toBe('T-12');
	expect(screenOf({ ...finale, scene: 'lobby' }, { offlineMs: 0, audio: 'blocked' })).toBe('T-07');
});

test('#4133: a TV moves to a new build at the start or between turns, never in an intro or a song', () => {
	const quiet = (
		scene: TvSnapshot['scene'],
		role: 'main' | 'board' | 'words' = 'main',
		shell: 'android' | 'browser' = 'android'
	) => {
		const s = { ...tv('arrive'), scene, now: null };
		const at = { ...s, screen: { ...s.screen, role } };
		// Sound not known yet, as after a reload: a blocked flag still reads T-07.
		return quietToReload(at, screenOf(at, { offlineMs: 0, audio: 'unknown' }), shell);
	};
	const scenes = Object.keys(SCENES) as TvSnapshot['scene'][];
	expect(scenes.filter((s) => quiet(s))).toEqual(['attract', 'waiting', 'lobby', 'phase', 'featured', 'so-far']);
	// #4151 review: a browser may come back on T-07, so never between turns, where nobody would tap it.
	expect(scenes.filter((s) => quiet(s, 'main', 'browser'))).toEqual(['attract', 'waiting', 'lobby']);
	// A copy follows its main: quiet in the lobby, not mid-song.
	expect([quiet('lobby', 'board'), quiet('lobby', 'words'), quiet('singing', 'board')]).toEqual([true, true, false]);
	expect([quiet('lobby', 'board', 'browser'), quiet('phase', 'words', 'browser')]).toEqual([true, false]);
	// Offline past 3 s (T-16) is quiet in either shell, as nothing plays then.
	const attract = { ...tv('arrive'), scene: 'attract' as const, now: null };
	const offline = screenOf(attract, { offlineMs: OFFLINE_SCREEN_MS + 1, audio: 'ok' });
	expect(offline).toBe('T-16');
	expect([quietToReload(attract, offline, 'android'), quietToReload(attract, offline, 'browser')]).toEqual([
		true,
		true
	]);
	// A song playing is never quiet, whatever the screen.
	const singing = tv('theo');
	expect(quietToReload(singing, 'T-02', 'android')).toBe(false);
});
