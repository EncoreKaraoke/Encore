// #3814: a song with no artist (a link or an untagged file) is its title alone on T-03's song line and Between's up
// next: no " -" after it. Server-rendered from the fixture door's rooms with every artist blanked.
import { plugin } from 'bun';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import { join } from 'node:path';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { DEFAULT_ROOM_SETTINGS } from '$lib/contract/core/settings';
import { toRoomSettings } from '$lib/contract/settings';
import { t } from '$lib/copy/en-tv';
import { buildTvSnapshot, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { at } from '$test';
// The screens read the server clock and the extras guard, runes modules.
import '../party/svelte-module';

plugin({
	name: 'svelte-server',
	setup(build) {
		build.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({
			contents: compile(readFileSync(path, 'utf8'), { filename: path, generate: 'server' }).js.code,
			loader: 'js'
		}));
	}
});

type Mod = { default: Component<Record<string, unknown>> };
const TvSplash = ((await import('$lib/tv/splash/TvSplash.svelte')) as Mod).default;
const IntroColumn = ((await import('$lib/tv/screens/IntroColumn.svelte')) as Mod).default;
const { introView, splashes } = await import('$lib/tv/screens/intro');
const { TvViews } = await import('$lib/tv/tv-store.svelte');
const T02Between = ((await import('$lib/tv/screens/T02Between.svelte')) as Mod).default;

const facts: TvFacts = {
	now: Date.parse('2026-12-05T22:41:00Z'),
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: 'http://192.168.1.20:3000',
	typed: (o) => o,
	stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: `/media/${songId}.json` })
};

/** A party moment's TV snapshot (tests/fixtures/party), every song's artist blanked. */
function tvOf(moment: string): TvSnapshot {
	const json = readFileSync(join(at('tests/fixtures/party'), `${moment}.json`), 'utf8');
	const room = JSON.parse(json, (k, v) => (k === 'artist' ? '' : v)).snapshot as RoomSnapshot;
	// The party fixtures predate `room.settings` (tv-snapshot.ts's shortcut): the defaults, as the fixture door
	// gives them (fixtures.ts readMoment).
	const settings = room.room.settings ?? toRoomSettings(DEFAULT_ROOM_SETTINGS);
	return buildTvSnapshot({ ...room, room: { ...room.room, settings } }, facts);
}

/** No dangling separator: no " -" closing an element's text or an artist attribute holding one alone. */
const dangles = (html: string) => /data-artist="\s*-\s*"| -\s*</.test(html);

test('byArtist is nothing for a song with no artist, " - {artist}" otherwise', () => {
	expect(t.tv.t03.byArtist('')).toBe('');
	expect(t.tv.t03.byArtist('Neil Diamond')).toBe(' - Neil Diamond');
});

test('T-03: the song line is the title alone', () => {
	const tv = tvOf('theo');
	const view = introView(tv);
	const who = new TvViews(() => tv).person(tv.now?.singer.singerId);
	// Theo's turn is the You're up splash (#6053), which TvApp draws (#6057): the title, and no separator or artist.
	expect(splashes(view) && !!who && !!view.song).toBe(true);
	const { body } = render(TvSplash, { props: { who, song: view.song, left: 5 } });
	expect(body).toMatch(/<bdi class="ti[^"]*">Mr Brightside<\/bdi>(<!--[^>]*-->)*<\/span>/);
	expect(body).not.toContain('class="sep');
	expect(dangles(body)).toBe(false);
	// T-03's column (a room song, the night's last song) says the song as `byArtist` does: no " -" either.
	const col = render(IntroColumn, { props: { tv, left: 5 } }).body;
	expect(col).toContain('Mr Brightside');
	expect(dangles(col)).toBe(false);
});

test("T-02: Between's up next is the title alone, with no separator (#6052)", () => {
	const tv = tvOf('crowd3');
	const { body } = render(T02Between, { props: { tv } });
	// The song line: the title, then the line's end, with no separator or artist (the header's anchor has its own).
	expect(body).toMatch(/data-song-meta[^>]*><bdi class="ti[^"]*">[^<]+<\/bdi>(<!--[^>]*-->)*<\/span>/);
	expect(dangles(body)).toBe(false);
});
