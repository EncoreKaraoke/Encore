// #3814: a song with no artist (a link or an untagged file) is its title alone on T-03's song line, T-02's up next,
// T-04's top band and the idea card: no " -" after it. Server-rendered from the fixture door's rooms with every artist blanked.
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
import { nowViewOf } from '$lib/tv/screens/t04';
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
const T03Intro = ((await import('$lib/tv/screens/T03Intro.svelte')) as Mod).default;
const T02Lobby = ((await import('$lib/tv/lobby/T02Lobby.svelte')) as Mod).default;
const IdeaCard = ((await import('$lib/tv/lobby/IdeaCard.svelte')) as Mod).default;
const TopBand = ((await import('$lib/tv/stage/TopBand.svelte')) as Mod).default;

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
	const { body } = render(T03Intro, { props: { tv } });
	// Theo's song: its title, then an empty artist half.
	expect(body).toMatch(/>Mr Brightside<span class="artist[^"]*"><\/span>/);
	expect(dangles(body)).toBe(false);
});

test("T-02: up next's song is the title alone, artist or not (DL-BLD-175)", () => {
	const tv = tvOf('crowd3');
	const { body } = render(T02Lobby, { props: { tv } });
	expect(body).toContain('data-song-line');
	expect(body).not.toContain('data-artist');
	expect(dangles(body)).toBe(false);
});

test('T-04: the top band is the title and " - {artist}", the title alone with no artist (#5644)', () => {
	const tv = tvOf('theo');
	const now = nowViewOf(tv.now!, tv.people)!;
	const bare = render(TopBand, { props: { singer: now.singer, song: now.song } }).body;
	expect(bare).toMatch(/<span class="song[^"]*">Mr Brightside<\/span>/);
	expect(bare).not.toContain('class="artist');
	expect(dangles(bare)).toBe(false);
	const named = render(TopBand, { props: { singer: now.singer, song: { ...now.song, artist: 'The Killers' } } }).body;
	expect(named).toMatch(/>Mr Brightside<\/span>(<!--[^>]*-->)*<span class="artist[^"]*"> - The Killers<\/span>/);
});

test('the idea card: the title alone, and " - {artist}" when there is one', () => {
	const bare = render(IdeaCard, { props: { song: { title: 'sweet-caroline', artist: '' }, sign: 'pink' } }).body;
	expect(bare).toContain('data-artist=""');
	expect(dangles(bare)).toBe(false);
	const named = render(IdeaCard, {
		props: { song: { title: 'Sweet Caroline', artist: 'Neil Diamond' }, sign: 'pink' }
	});
	expect(named.body).toContain('data-artist=" - Neil Diamond"');
});
