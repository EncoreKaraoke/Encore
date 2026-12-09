// The library route reads every song's tags in one query, `app.media.tagsByMedia('tag')`. The 'tag' KIND matters:
// tagsOf defaults to 'genre', and the sidecar write path stores under 'tag', so a read with the wrong (or defaulted)
// kind returns NOTHING even though tags exist. These tests prove reading with 'tag' returns exactly what setTags
// wrote, that the default 'genre' read does NOT see it, and that the one-query read gives each song what tagsOf does.
import { test, expect } from 'bun:test';
import { MediaRepository } from '$lib/server/media/repository';
import { migratedDb } from '$lib/server/db/test-db';
import { instrumentalKey } from '$lib/server/media/paths';
import type { Media } from '$lib/contract';
import { EMPTY_SONG_PROFILE } from '$lib/contract';

const processed = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: 'Song ' + id,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: instrumentalKey(id),
	songProfile: { ...EMPTY_SONG_PROFILE }
});

test("tagsOf(id, 'tag') returns exactly the tag-kind values setTags wrote", () => {
	const repo = new MediaRepository(migratedDb());
	repo.upsert(processed('m1'));
	repo.setTags('m1', 'tag', ['Acoustic', '80s', 'duet']);
	// normalised at the write boundary: trimmed + lower-cased + de-duped, order preserved on read.
	expect(repo.tagsOf('m1', 'tag').sort()).toEqual(['80s', 'acoustic', 'duet']);
});

test("the default 'genre' read does NOT see tag-kind values — the kind argument is load-bearing", () => {
	const repo = new MediaRepository(migratedDb());
	repo.upsert(processed('m1'));
	repo.setTags('m1', 'tag', ['acoustic']);
	// A route that called tagsOf(id) without the kind would land here: empty, tag chips gone.
	expect(repo.tagsOf('m1')).toEqual([]);
	expect(repo.tagsOf('m1', 'tag')).toEqual(['acoustic']);
});

test('a song with no tags yields an empty array, so its row omits the chips', () => {
	const repo = new MediaRepository(migratedDb());
	repo.upsert(processed('m2'));
	expect(repo.tagsOf('m2', 'tag')).toEqual([]);
});

test("tagsByMedia('tag') gives each song what tagsOf(id, 'tag') does, in one read; no tags, no entry", () => {
	const repo = new MediaRepository(migratedDb());
	for (const id of ['m1', 'm2', 'm3']) repo.upsert(processed(id));
	repo.setTags('m1', 'tag', ['rock', '80s', 'duet']);
	repo.setTags('m2', 'tag', ['ballad']);
	repo.setTags('m2', 'genre', ['pop']);
	repo.setTags('m3', 'genre', ['jazz']);
	const all = repo.tagsByMedia('tag');
	expect(all.get('m1')).toEqual(repo.tagsOf('m1', 'tag'));
	expect(all.get('m2')).toEqual(['ballad']);
	expect(all.has('m3')).toBe(false);
});
