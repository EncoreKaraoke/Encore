// #5942: a crate's and a playlist's songs carry the box's cover path as `art`, as Search's and the shelves' do
// (songs/art.ts). A cover off the allowlist, or none, carries no art.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type Song } from '$lib/contract';
import type { CratesDeps } from '$lib/server/crates/deps';
import { Crates } from '$lib/server/crates/repository';
import { crateOf } from '$lib/server/crates/service';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { thumbKey } from '$lib/server/media/thumbs';
import type { PlaylistsDeps } from '$lib/server/playlists/deps';
import type { PlaylistItemRow, PlaylistRow } from '$lib/server/playlists/repository';
import { playlistOf } from '$lib/server/playlists/service';

const T = Date.parse('2026-12-20T20:00:00Z');
const COVER = 'https://i.ytimg.com/vi/A/mqdefault.jpg';
const IDS = ['A', 'B', 'C'];

const media = (id: string, thumbnail?: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: `Song ${id}`,
	durationSec: 180,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE,
	...(thumbnail ? { thumbnail } : {})
});
// A has an allowlisted cover, B one off the allowlist, C none.
const lib = [media('A', COVER), media('B', 'https://evil.example/b.jpg'), media('C')];
const mediaById = new Map(lib.map((m) => [m.id, m]));
const want = { A: `/api/songs/A/cover?v=${thumbKey(COVER).slice(0, 12)}`, B: undefined, C: undefined };
const arts = (songs: Song[]) => Object.fromEntries(songs.map((s) => [s.id, s.art]));

const base = {
	mediaById,
	pendingDeletes: new Set<string>(),
	state: { entries: [] },
	jobs: { songFailed: () => false },
	workerHub: { canMake: () => true },
	now: () => T
};

test('#5942: a crate’s songs carry `art`', () => {
	const crates = new Crates(seedRows(migratedDb(), { media: IDS, participants: ['sam'], room: 'room-1' }));
	const row = crates.create('room-1', 'Belters', null, 'sam', T);
	for (const id of IDS) crates.addItem(row.id, id, T);
	const app = {
		...base,
		crates,
		activeRoomId: 'room-1',
		rooms: { featured: () => ({ crateId: null, by: null }) },
		singers: { byId: () => null }
	} as unknown as CratesDeps;
	expect(arts(crateOf(app, row, 'sam').songs)).toEqual(want);
});

test('#5942: a playlist’s songs carry `art`', () => {
	const row: PlaylistRow = {
		id: 'p1',
		singerId: 'sam',
		personId: null,
		name: 'Mine',
		createdAt: T,
		updatedAt: T,
		lastUsedAt: null
	};
	const items: PlaylistItemRow[] = IDS.map((id, position) => ({
		id: `i${id}`,
		playlistId: row.id,
		mediaRefSource: 'youtube',
		mediaRef: id,
		title: `Song ${id}`,
		artist: null,
		position,
		addedAt: T
	}));
	const app = { ...base, playlists: { itemsOf: () => items } } as unknown as PlaylistsDeps;
	const pl = playlistOf(app, row, 'sam');
	expect(arts(pl.songs)).toEqual(want);
	expect(arts(pl.preview)).toEqual(want);
});
