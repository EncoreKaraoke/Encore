// `meta/<id>.json`: a one-way export of the song's row, and the import that puts the library back after `db:reset`.
// The export -> reset -> import round trip of every field is media-roundtrip.test.ts.
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media } from '$lib/contract';
import { migratedDb } from '$lib/server/db/test-db';
import { MediaRepository } from '$lib/server/media/repository';
import {
	exportFromFile,
	exportFromV7,
	exportMissing,
	exportSidecar,
	importSidecars,
	mediaFromV7,
	queueSidecarTask,
	readSidecar,
	sweepSidecarTemps,
	writeSidecar,
	SIDECAR_SCHEMA,
	type SidecarV7
} from '$lib/server/media/sidecar';
import { metaDir } from '$lib/server/media/paths';
import { v7File } from './db-wipe';

const NOW = 1_788_400_000_000;

// A real-shaped row: the uploader in `artist`, the real artist buried in `title`.
const media = (over: Partial<Media> = {}): Media => ({
	id: 'm1',
	source: 'youtube',
	sourceRef: 'djV11Xbc914',
	title: 'Britney Spears - Baby One More Time (Lyrics)',
	artist: '7clouds',
	durationSec: 210,
	thumbnail: 'https://i.ytimg.com/vi/x/hq.jpg',
	stemStatus: 'none',
	...over
});

let root: string;
let savedMeta: string | undefined;
let savedRoot: string | undefined;

beforeEach(() => {
	savedMeta = process.env.ENCORE_META_DIR;
	savedRoot = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-meta-'));
	process.env.MEDIA_DIR = root;
	delete process.env.ENCORE_META_DIR;
});
afterEach(() => {
	if (savedMeta === undefined) delete process.env.ENCORE_META_DIR;
	else process.env.ENCORE_META_DIR = savedMeta;
	if (savedRoot === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = savedRoot;
	rmSync(root, { recursive: true, force: true });
});

/** A repository holding `songs`, and the record of the first. */
function stored(...songs: Media[]) {
	const repo = new MediaRepository(migratedDb());
	for (const m of songs) repo.upsert(m);
	return { repo, x: repo.exportOf(songs[0]!.id)! };
}

const path = (id: string) => join(root, 'meta', `${id}.json`);

/** Every console.warn while `fn` runs. */
async function warnings(fn: () => Promise<void>): Promise<string[]> {
	const seen: string[] = [];
	const orig = console.warn;
	console.warn = (...args: unknown[]) => void seen.push(args.map(String).join(' '));
	try {
		await fn();
	} finally {
		console.warn = orig;
	}
	return seen;
}

describe('the file', () => {
	it('is schema 8, the row whole, pretty-printed so a person can read what a backup holds', async () => {
		const { x } = stored(media());
		await writeSidecar(x);
		const text = readFileSync(path('m1'), 'utf8');
		expect(text).toContain('\n  ');
		expect(JSON.parse(text)).toMatchObject({
			id: 'm1',
			schema: SIDECAR_SCHEMA,
			media: { id: 'm1', rawUploader: '7clouds' }
		});
		expect(SIDECAR_SCHEMA).toBe(8);
		expect(await readSidecar('m1')).toEqual(x);
	});

	it('is written atomically: no temp is left behind, and a rewrite is read whole', async () => {
		const { repo, x } = stored(media());
		await writeSidecar(x);
		repo.upsert(media({ instrumentalRef: 'derived/stems/m1-instrumental.m4a', stemStatus: 'ready' }));
		await writeSidecar(repo.exportOf('m1')!);
		expect(readdirSync(join(root, 'meta'))).toEqual(['m1.json']);
		expect((await readSidecar('m1'))?.media.instrumentalRef).toBe('derived/stems/m1-instrumental.m4a');
	});

	it('a missing file is null and silent; an unreadable or wrong-shaped one is null with a warning', async () => {
		const { x } = stored(media());
		const seen = await warnings(async () => {
			expect(await readSidecar('never-existed')).toBeNull();
		});
		expect(seen).toEqual([]);
		await writeSidecar(x);
		for (const bad of ['{ half a fi', '{"not":"a sidecar"}', JSON.stringify({ id: 'm1' })]) {
			writeFileSync(path('m1'), bad);
			const w = await warnings(async () => {
				expect(await readSidecar('m1')).toBeNull();
			});
			expect(w.length).toBe(1);
			expect(w[0]).toContain('m1.json');
		}
	});

	it('a record renamed over between the existence check and the read is still read whole', async () => {
		// Guards against a return to reading the file with `Bun.file` (#1185): any Bun.file handle on it sees it
		// replaced by a longer one right after `exists()`.
		const { repo, x } = stored(media());
		await writeSidecar(x);
		repo.setTags(
			'm1',
			'tag',
			Array.from({ length: 50 }, (_, i) => `tag-${i}`)
		);
		const staged = join(metaDir(), 'staged.tmp');
		writeFileSync(staged, JSON.stringify({ id: 'm1', schema: SIDECAR_SCHEMA, ...repo.exportOf('m1') }));
		const bun = Bun as unknown as { file: typeof Bun.file };
		const realFile = bun.file;
		bun.file = ((p: string, opts?: BlobPropertyBag) => {
			const f = realFile(p, opts);
			if (p !== path('m1')) return f;
			const exists = f.exists.bind(f);
			f.exists = async () => {
				const found = await exists();
				renameSync(staged, path('m1'));
				return found;
			};
			return f;
		}) as typeof Bun.file;
		try {
			expect(await readSidecar('m1')).not.toBeNull();
		} finally {
			bun.file = realFile;
		}
	});
});

describe('reading a schema-8 file', () => {
	const file = (over: Record<string, unknown>) => {
		const { x } = stored(media());
		return { id: 'm1', schema: 8, ...x, media: { ...x.media, ...over } };
	};

	it('refuses a column of the wrong type, an unknown status, a missing required column, or another id', () => {
		expect(exportFromFile('m1', file({}))).not.toBeNull();
		expect(exportFromFile('m1', file({ durationSec: '210' }))).toBeNull();
		expect(exportFromFile('m1', file({ stemStatus: 'bogus' }))).toBeNull();
		expect(exportFromFile('m1', file({ title: undefined }))).toBeNull();
		expect(exportFromFile('m1', file({ id: 'm2' }))).toBeNull();
		expect(exportFromFile('m2', file({}))).toBeNull();
	});

	it('drops a kept original that is not the song own, and clamps the lyrics nudge', () => {
		const x = exportFromFile(
			'm1',
			file({ originalRef: '../../outside.webm', originalBytes: 10, lyricsOffsetMs: 12_345 })
		);
		expect(x?.media).toMatchObject({ originalRef: null, originalBytes: null, lyricsOffsetMs: 3000 });
		const kept = exportFromFile('m1', file({ originalRef: 'audio/m1.webm', originalBytes: 4_050_000 }));
		expect(kept?.media).toMatchObject({ originalRef: 'audio/m1.webm', originalBytes: 4_050_000 });
	});

	it('keeps only well-formed tags and lyrics edits', () => {
		const x = exportFromFile('m1', {
			...file({}),
			tags: [{ kind: 'tag', value: 'pop' }, { kind: 'nope', value: 'x' }, { kind: 'genre' }],
			lyricsEdits: [
				{ rev: 1, at: 2, text: 'a' },
				{ rev: 'x', at: 1 }
			],
			notSame: ['m2', 3]
		});
		expect(x?.tags).toEqual([{ kind: 'tag', value: 'pop' }]);
		expect(x?.lyricsEdits).toEqual([{ rev: 1, at: 2, text: 'a' }]);
		expect(x?.notSame).toEqual(['m2']);
	});
});

describe('reading a schema-7 file', () => {
	const v7 = (over: Partial<Media> = {}, edit?: (s: SidecarV7) => void) => {
		const s = v7File(media(over), NOW);
		edit?.(s);
		return s;
	};

	it('keeps the RAW title unless the host renamed the song', () => {
		expect(mediaFromV7(v7()).title).toBe('Britney Spears - Baby One More Time (Lyrics)');
		const renamed = v7({}, (s) => {
			s.canonical.title = 'Baby One More Time';
			s.provenance.title = { by: 'manual', confidence: 'high' };
		});
		expect(mediaFromV7(renamed).title).toBe('Baby One More Time');
	});

	it('a processed song comes back READY, so it is not re-processed', () => {
		const back = mediaFromV7(v7({ instrumentalRef: 'derived/stems/m1-instrumental.m4a' }));
		expect(back.stemStatus).toBe('ready');
		expect(back.instrumentalRef).toBe('derived/stems/m1-instrumental.m4a');
	});

	it('a guessed artist or title never becomes a canonical', () => {
		const guessed = v7({ artistCanonical: 'Britney Spears' }, (s) => {
			s.provenance = {
				artist: { by: 'uploader-fallback', confidence: 'low' },
				title: { by: 'uploader-fallback', confidence: 'low' }
			};
		});
		expect(mediaFromV7(guessed)).toMatchObject({ artistCanonical: undefined, titleCanonical: undefined });
		const cited = v7({ artistCanonical: 'Britney Spears', mbid: 'mb-1' }, (s) => {
			s.provenance = {
				artist: { by: 'musicbrainz', confidence: 'high' },
				title: { by: 'musicbrainz', confidence: 'high' }
			};
		});
		expect(mediaFromV7(cited)).toMatchObject({
			artistCanonical: 'Britney Spears',
			mbid: 'mb-1',
			annotation: { source: 'musicbrainz', confidence: 'high' }
		});
	});

	it('takes only an audio/<id>.<known ext> original with a positive size, and never an upload one', () => {
		const withAudio = (audio: string, bytes: unknown, source: Media['source'] = 'youtube') =>
			mediaFromV7(
				v7({ source }, (s) => {
					s.artifacts.audio = audio;
					s.artifacts.audioBytes = bytes as number;
				})
			);
		expect(withAudio('audio/m1.webm', 4_050_000)).toMatchObject({
			originalRef: 'audio/m1.webm',
			originalBytes: 4_050_000
		});
		for (const [audio, bytes] of [
			['../../outside.webm', 10],
			['audio/m2.webm', 10],
			['audio/m1.flac', 10],
			['audio/m1.webm', 0],
			['audio/m1.webm', null]
		] as const)
			expect(withAudio(audio, bytes).originalRef).toBeUndefined();
		expect(withAudio('audio/m1.webm', 4_050_000, 'local').originalRef).toBeUndefined();
	});

	it('carries the library, names, tags, lyrics edits and pairs into the row', () => {
		const s = v7({}, (s) => {
			s.canonical = { ...s.canonical, album: 'Hits', year: 1998, genre: ['pop'], language: 'en' };
			s.provenance = { artist: { by: 'title-split', confidence: 'medium' } };
			s.library = {
				tags: ['banger'],
				addedAt: NOW - 99,
				playCount: 7,
				lastPlayedAt: NOW - 5,
				keep: true,
				notSame: ['m2']
			};
			s.artifacts.lyricsEditHistory = [{ rev: 1, at: NOW - 3, text: 'old words' }];
			s.artifacts.lyricsOffsetMs = -250;
		});
		const x = exportFromV7(s);
		expect(x.media).toMatchObject({
			rawTitle: 'Britney Spears - Baby One More Time (Lyrics)',
			rawUploader: '7clouds',
			album: 'Hits',
			year: 1998,
			language: 'en',
			addedAt: NOW - 99,
			fetchedAt: NOW,
			playCount: 7,
			lastPlayedAt: NOW - 5,
			kept: true,
			lyricsOffsetMs: -250
		});
		expect(JSON.parse(x.media.provenance!)).toEqual(s.provenance);
		expect(x.tags).toEqual([
			{ kind: 'genre', value: 'pop' },
			{ kind: 'tag', value: 'banger' }
		]);
		expect(x.lyricsEdits).toEqual([{ rev: 1, at: NOW - 3, text: 'old words' }]);
		expect(x.notSame).toEqual(['m2']);
		expect(exportFromFile('m1', JSON.parse(JSON.stringify(s)))).toEqual(x);
	});
});

describe('the import', () => {
	it('THE POINT: an empty database is rebuilt from meta/, files of either schema', async () => {
		const { x } = stored(media({ id: 'a', instrumentalRef: 'derived/stems/a-instrumental.m4a', stemStatus: 'ready' }));
		await writeSidecar(x);
		writeFileSync(path('b'), JSON.stringify(v7File(media({ id: 'b' }), NOW)));
		const fresh = new MediaRepository(migratedDb());
		expect((await importSidecars(fresh)).sort()).toEqual(['a', 'b']);
		expect(fresh.byId('a')).toMatchObject({ stemStatus: 'ready', instrumentalRef: 'derived/stems/a-instrumental.m4a' });
		expect(fresh.byId('b')?.stemStatus).toBe('none');
	});

	it('reads nothing into a database that has any song: its rows are the truth, files or not', async () => {
		const { repo, x } = stored(media({ id: 'a' }));
		await writeSidecar({ ...x, media: { ...x.media, title: 'FROM THE FILE' } });
		// A song only meta/ has is not put back either: only a reset database imports.
		await writeSidecar({ ...x, media: { ...x.media, id: 'b', sourceRef: 'other' } });
		expect(await importSidecars(repo)).toEqual([]);
		expect(repo.byId('a')?.title).toBe('Britney Spears - Baby One More Time (Lyrics)');
		expect(repo.byId('b')).toBeUndefined();
	});

	it('a song written while a reset database imports does not stop the import', async () => {
		await writeSidecar(stored(media({ id: 'a' })).x);
		const fresh = new MediaRepository(migratedDb());
		const importing = importSidecars(fresh);
		// A search a phone ran at boot, before the import's first read.
		fresh.upsert(media({ id: 'searched', sourceRef: 'other' }));
		expect(await importing).toEqual(['a']);
	});

	it('writes a pair once both songs are in, whichever file is read first', async () => {
		const { repo } = stored(media({ id: 'a' }), media({ id: 'b' }), media({ id: 'c' }));
		repo.markNotSame('a', 'b');
		for (const id of ['a', 'b', 'c']) await writeSidecar(repo.exportOf(id)!);
		// A pair naming a song meta/ does not hold is dropped.
		await writeSidecar({ ...repo.exportOf('c')!, notSame: ['gone'] });
		const fresh = new MediaRepository(migratedDb());
		await importSidecars(fresh);
		expect(fresh.notSameOf('a')).toEqual(['b']);
		expect(fresh.notSameOf('b')).toEqual(['a']);
		expect(fresh.notSameOf('c')).toEqual([]);
	});
});

describe('the export', () => {
	it('writes the row as it is when the task runs, so a late export never writes an older state', async () => {
		const { repo } = stored(media());
		let release!: () => void;
		const gate = new Promise<void>((r) => (release = r));
		void queueSidecarTask('m1', () => gate);
		const exported = exportSidecar('m1', (id) => repo.exportOf(id));
		repo.setKept('m1', true);
		release();
		await exported;
		expect((await readSidecar('m1'))?.media.kept).toBe(true);
	});

	it('writes nothing for a song that is gone', async () => {
		await exportSidecar('ghost', () => undefined);
		expect(existsSync(path('ghost'))).toBe(false);
	});

	it('a reader never sees a half-written record while it is being replaced', async () => {
		const { repo } = stored(media());
		await exportSidecar('m1', (id) => repo.exportOf(id));
		let writing = true;
		// Each write is longer than the last, the case a read cut at the old length breaks.
		const writer = (async () => {
			for (let i = 1; i <= 150; i++) {
				repo.setTags(
					'm1',
					'tag',
					Array.from({ length: i }, (_, n) => `t${n}`)
				);
				await exportSidecar('m1', (id) => repo.exportOf(id));
			}
			writing = false;
		})();
		let reads = 0;
		while (writing) {
			expect(await readSidecar('m1')).not.toBeNull();
			reads++;
		}
		await writer;
		expect(reads).toBeGreaterThan(0);
		expect((await readSidecar('m1'))?.tags).toHaveLength(150);
	});

	it('the boot pass writes a file for every song with none, once', async () => {
		const { repo } = stored(media({ id: 'a' }), media({ id: 'b' }));
		await writeSidecar(repo.exportOf('a')!);
		const exportOf = (id: string) => repo.exportOf(id);
		expect(await exportMissing(['a', 'b'], exportOf)).toBe(1);
		expect(existsSync(path('b'))).toBe(true);
		expect(await exportMissing(['a', 'b'], exportOf)).toBe(0);
	});
});

describe('sweepSidecarTemps', () => {
	it('removes a crash-left temp over a minute old, and nothing else', async () => {
		await writeSidecar(stored(media()).x);
		const old = join(metaDir(), '.m1.1.1.a.tmp');
		const fresh = join(metaDir(), '.m1.2.2.b.tmp');
		writeFileSync(old, '{');
		writeFileSync(fresh, '{');
		const now = Date.now();
		utimesSync(old, (now - 120_000) / 1000, (now - 120_000) / 1000);
		expect(await sweepSidecarTemps(now)).toBe(1);
		expect(existsSync(old)).toBe(false);
		expect(existsSync(fresh)).toBe(true);
		expect(await readSidecar('m1')).not.toBeNull();
	});
});
