// #5429: the media row is the truth and meta/ is its export. Export -> reset -> import must give back every field the
// library holds: Keep, "They're different", plays and the last play, the added and fetched dates, the lyrics edit
// history, the raw title and uploader, album, year, genre, language, tags and the per-field provenance.
import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media } from '$lib/contract';
import { migratedDb } from '$lib/server/db/test-db';
import { MediaRepository } from '$lib/server/media/repository';
import { exportSidecar, importSidecars, readSidecar } from '$lib/server/media/sidecar';
import { renameSong } from '$lib/server/media/library-manage';
import { LYRICS_HISTORY_MAX } from '$lib/server/jobs/lyrics-edit';
import { v7File } from './db-wipe';

const NOW = 1_788_400_000_000;

let dir: string;
let saved: string | undefined;
beforeEach(() => {
	saved = process.env.ENCORE_META_DIR;
	dir = mkdtempSync(join(tmpdir(), 'encore-roundtrip-'));
	process.env.ENCORE_META_DIR = dir;
});
afterEach(() => {
	if (saved === undefined) delete process.env.ENCORE_META_DIR;
	else process.env.ENCORE_META_DIR = saved;
	rmSync(dir, { recursive: true, force: true });
});

const song = (id: string, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: `yt-${id}`,
	title: 'Britney Spears - Baby One More Time (Lyrics)',
	artist: '7clouds',
	durationSec: 210,
	stemStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	lyricsStatus: 'ready',
	lyricsRef: `derived/lyrics/${id}-lrclib.json`,
	lyricsOffsetMs: -250,
	...over
});

it('export -> reset -> import gives back every field of every song', async () => {
	// The library as the running app builds it: every write exports, as app.ts wires it.
	const db = migratedDb();
	const repo: MediaRepository = new MediaRepository(db, (id) => void exportSidecar(id, (x) => repo.exportOf(x)));

	// 'b' came from a schema-7 file, the only way album, year and language reach a row.
	const old = v7File(song('b'), NOW - 9000);
	old.canonical = { ...old.canonical, album: 'Baby One More Time', year: 1999, language: 'en', genre: ['pop', '90s'] };
	old.provenance = {
		artist: { by: 'title-split', confidence: 'medium' },
		title: { by: 'title-split', confidence: 'medium' },
		year: { by: 'musicbrainz', confidence: 'high' }
	};
	old.library = { tags: ['banger'], addedAt: NOW - 8000, playCount: 5, lastPlayedAt: NOW - 7000, keep: true };
	writeFileSync(join(dir, 'b.json'), JSON.stringify(old));
	expect(await importSidecars(repo)).toEqual(['b']);

	// 'a' is renamed by the host, kept, played, its lyrics edited three times, tagged.
	const a = song('a');
	repo.upsert(a);
	renameSong(a, { title: 'Baby One More Time', artist: 'Britney Spears' }, (m) => repo.upsert(m));
	repo.setKept('a', true);
	repo.bumpPlay('a', NOW - 100);
	repo.bumpPlay('a', NOW - 50);
	for (const rev of [1, 2, 3])
		repo.pushLyricsEdit('a', { rev, at: NOW - 40 + rev, text: `words ${rev}` }, LYRICS_HISTORY_MAX);
	repo.setTags('a', 'genre', ['pop']);
	repo.setTags('a', 'tag', ['duet', 'opener']);
	repo.setTags('a', 'mood', ['banger']);
	// 'c' is named by MusicBrainz, and the host said it is not 'a'.
	repo.upsert(
		song('c', {
			title: 'Toxic',
			mbid: 'mb-7',
			artistCanonical: 'Britney Spears',
			titleCanonical: 'Toxic',
			annotation: { source: 'musicbrainz', confidence: 'high' }
		})
	);
	repo.markNotSame('a', 'c');

	const ids = ['a', 'b', 'c'];
	// Every export queued so far has landed once a later one for the same song has.
	for (const id of ids) await exportSidecar(id, (x) => repo.exportOf(x));
	const before = ids.map((id) => repo.exportOf(id));
	for (const [i, id] of ids.entries()) expect(await readSidecar(id)).toEqual(before[i]!);

	// db:reset, then the boot import.
	const fresh = new MediaRepository(migratedDb());
	expect((await importSidecars(fresh)).sort()).toEqual(ids);
	expect(ids.map((id) => fresh.exportOf(id))).toEqual(before);

	// Named, so a field dropped from both sides of the comparison above still reds here.
	const ra = fresh.exportOf('a')!;
	expect(ra.media).toMatchObject({
		title: 'Baby One More Time',
		artistCanonical: 'Britney Spears',
		titleCanonical: 'Baby One More Time',
		rawTitle: 'Britney Spears - Baby One More Time (Lyrics)',
		rawUploader: '7clouds',
		kept: true,
		playCount: 2,
		lastPlayedAt: NOW - 50,
		lyricsOffsetMs: -250
	});
	expect(ra.media.addedAt).toBe(before[0]!.media.addedAt);
	expect(ra.media.fetchedAt).toBe(before[0]!.media.fetchedAt);
	expect(JSON.parse(ra.media.provenance!)).toMatchObject({
		artist: { by: 'manual', confidence: 'high' },
		title: { by: 'manual', confidence: 'high' }
	});
	expect(ra.lyricsEdits).toEqual([1, 2, 3].map((rev) => ({ rev, at: NOW - 40 + rev, text: `words ${rev}` })));
	expect(ra.tags).toEqual([
		{ kind: 'genre', value: 'pop' },
		{ kind: 'mood', value: 'banger' },
		{ kind: 'tag', value: 'duet' },
		{ kind: 'tag', value: 'opener' }
	]);
	expect(ra.notSame).toEqual(['c']);
	expect(fresh.notSameOf('c')).toEqual(['a']);

	const rb = fresh.exportOf('b')!;
	expect(rb.media).toMatchObject({
		album: 'Baby One More Time',
		year: 1999,
		language: 'en',
		addedAt: NOW - 8000,
		fetchedAt: NOW - 9000,
		playCount: 5,
		lastPlayedAt: NOW - 7000,
		kept: true
	});
	expect(JSON.parse(rb.media.provenance!).year).toEqual({ by: 'musicbrainz', confidence: 'high' });
	expect(rb.tags).toEqual([
		{ kind: 'genre', value: '90s' },
		{ kind: 'genre', value: 'pop' },
		{ kind: 'tag', value: 'banger' }
	]);

	const rc = fresh.exportOf('c')!;
	expect(rc.media).toMatchObject({ mbid: 'mb-7', artistCanonical: 'Britney Spears', annotationSource: 'musicbrainz' });
	expect(JSON.parse(rc.media.provenance!).artist).toEqual({ by: 'musicbrainz', confidence: 'high' });
	// The runtime reads it as it did before the reset.
	expect(fresh.byId('a')).toEqual(repo.byId('a'));
	expect(fresh.isKept('b')).toBe(true);
});
