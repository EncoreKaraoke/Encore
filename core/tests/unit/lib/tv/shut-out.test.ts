import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvScreenState } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import { buildTvSnapshot } from '$lib/server/tv/tv-snapshot';
import { screenOf } from '$lib/tv/screen-of';
import { t } from '$lib/copy/en-tv';

// T-15 Copy: shut out (§5, §7): who took the screen out reaches the TV by name, whether or not anything else on the TV
// names them; the fixture's `screen=` shuts it out whatever the scene. The page half is specs/tv/T-15.spec.ts.

const NOW = Date.parse('2026-12-05T21:00:00Z');
const BASE: TvScreenState = { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false };

function tvAt(screen: string, host?: string) {
	const f = buildFixture({ at: 'crowd8', states: [], overrides: { screen, ...(host && { host }) } as never }, NOW);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { ...BASE, ...f.tv.shutOut },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' }),
		scene: {}
	});
}

test("removed: the remover is in the TV snapshot's people, by first name, so T-15 can name them", () => {
	const tv = tvAt('removed');
	expect(tv.screen.status).toBe('removed');
	const by = tv.screen.removedBy!.singerId;
	expect(tv.people[by]?.firstName).toBe('Sam');
	expect(screenOf(tv, { offlineMs: 0, audio: 'unknown' })).toBe('T-15');
	// With a host, the host took it out, and is still named by their own name (R4C-15).
	const hosted = tvAt('removed', 'alex');
	expect(hosted.people[hosted.screen.removedBy!.singerId]?.firstName).toBe('Alex');
});

test("too many: no remover, and the prototype's cap of 3, whatever the box's limit", () => {
	const tv = tvAt('too-many');
	expect(tv.screen).toMatchObject({ status: 'too-many', limit: 3 });
	expect(tv.screen.removedBy).toBeUndefined();
	expect(screenOf(tv, { offlineMs: 0, audio: 'unknown' })).toBe('T-15');
	// "1 screen", never "1 screens" (a box set to ENCORE_MAX_SCREENS=1).
	expect(t.tv.t15.tooMany.body(1)).toStartWith('This party already shows on 1 screen. ');
	expect(t.tv.t15.tooMany.body(4)).toStartWith('This party already shows on 4 screens. ');
});
