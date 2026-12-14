// Browse by artist. The catalog holds every search result ever materialised (271 rows
// for 7 processed songs on the live box), so the invariant under test is that browse only ever shows
// songs you can actually SING, and that an uncertain artist never becomes a heading.
import { beforeEach, describe, expect, it } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { MediaRepository } from '$lib/server/media/repository';
import type { Media } from '$lib/contract';
import { EMPTY_SONG_PROFILE } from '$lib/contract';
import { instrumentalKey } from '$lib/server/media/paths';
import { media as mediaTable } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';

const media = (id: string, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'ref-' + id,
	title: 'Title ' + id,
	artist: 'some-uploader',
	durationSec: 200,
	stemStatus: 'none',
	...over
});

const processed = (id: string, over: Partial<Media> = {}) =>
	media(id, {
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: instrumentalKey(id),
		songProfile: EMPTY_SONG_PROFILE,
		...over
	});

let repo: MediaRepository;
let db: ReturnType<typeof migratedDb>;

beforeEach(() => {
	db = migratedDb();
	repo = new MediaRepository(db);
});

/** A processed song MusicBrainz named, as the worker's annotation writes it. */
const named = (id: string, artist: string, over: Partial<Media> = {}) =>
	processed(id, { artistCanonical: artist, annotation: { source: 'musicbrainz', confidence: 'high' }, ...over });

describe('canonical metadata in the row', () => {
	it('stores and reads back a cited canonical artist', () => {
		repo.upsert(named('a', 'Daft Punk'));
		expect(repo.artistFacets()).toEqual([{ artist: 'Daft Punk', count: 1 }]);
	});

	it('a NULL canonical artist is excluded from the facets, not bucketed as Unknown', () => {
		// This is the low-confidence case: better no heading than a wrong one. An "Unknown" bucket of
		// 40 songs would be the uploader-as-artist bug wearing a different hat.
		repo.upsert(processed('a'));
		expect(repo.artistFacets()).toEqual([]);
	});

	it('a later write of the song leaves its album and year alone', () => {
		// Album and year are not on Media: only an import writes them, so no ordinary write may re-null them.
		repo.upsert(named('a', 'Daft Punk'));
		db.update(mediaTable).set({ album: 'Discovery', year: 2001 }).where(eq(mediaTable.id, 'a')).run();
		repo.upsert(named('a', 'Daft Punk Deluxe'));
		const row = db.select().from(mediaTable).where(eq(mediaTable.id, 'a')).get()!;
		expect(row.artistCanonical).toBe('Daft Punk Deluxe');
		expect(row.album).toBe('Discovery');
		expect(row.year).toBe(2001);
	});
});

describe('media tags (setTags/tagsOf machinery)', () => {
	it('setTags is idempotent and replaces the whole set for that kind', () => {
		repo.upsert(processed('a'));
		repo.setTags('a', 'tag', ['pop', 'pop', 'POP ']); // dupes + case + whitespace collapse to one
		expect(repo.tagsOf('a', 'tag')).toEqual(['pop']);

		repo.setTags('a', 'tag', ['soul', 'motown']);
		expect(repo.tagsOf('a', 'tag').sort()).toEqual(['motown', 'soul']); // replaced, not merged
	});

	it('kinds are independent — setting one kind leaves another alone', () => {
		repo.upsert(processed('a'));
		repo.setTags('a', 'tag', ['pop']);
		repo.setTags('a', 'mood', ['banger']);
		repo.setTags('a', 'tag', ['rock']);
		expect(repo.tagsOf('a', 'tag')).toEqual(['rock']);
		expect(repo.tagsOf('a', 'mood')).toEqual(['banger']);
	});

	it('an empty set clears the tags', () => {
		repo.upsert(processed('a'));
		repo.setTags('a', 'tag', ['pop']);
		repo.setTags('a', 'tag', []);
		expect(repo.tagsOf('a', 'tag')).toEqual([]);
	});
});

describe('browse only shows singable songs', () => {
	beforeEach(() => {
		// two processed songs by one artist, one processed by another, and an UNPROCESSED one that must not appear
		repo.upsert(named('c1', 'Daft Punk'));
		repo.upsert(named('c2', 'Daft Punk'));
		repo.upsert(named('c3', 'Queen'));
		// a plain search result — cannot be sung without vocals
		repo.upsert(
			media('raw1', { artistCanonical: 'Daft Punk', annotation: { source: 'musicbrainz', confidence: 'high' } })
		);
	});

	it('artist facets count only ready songs, most first', () => {
		expect(repo.artistFacets()).toEqual([
			{ artist: 'Daft Punk', count: 2 }, // raw1 is NOT counted despite its canonical artist
			{ artist: 'Queen', count: 1 }
		]);
	});

	it("byArtist returns that artist's ready songs only", () => {
		expect(
			repo
				.byArtist('Daft Punk')
				.map((m) => m.id)
				.sort()
		).toEqual(['c1', 'c2']);
		expect(repo.byArtist('Queen').map((m) => m.id)).toEqual(['c3']);
		expect(repo.byArtist('Nobody')).toEqual([]);
	});

	it('browsed rows are full Media, so a one-tap re-queue still works', () => {
		const [m] = repo.byArtist('Queen');
		expect(m.instrumentalRef).toBe(instrumentalKey('c3'));
		expect(m.stemStatus).toBe('ready');
	});
});
