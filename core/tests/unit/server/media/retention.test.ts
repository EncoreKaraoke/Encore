// guard: retention. Nothing UNRECOVERABLE is ever deleted — `audio/` and `meta/` are untouchable and only
// `derived/` is evictable, and pre-policy WAVs are recompressed in place so the song stays singable.
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import * as fs from 'node:fs';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media, ServerEvent } from '$lib/contract';
import { bootPasses } from '$lib/server/boot-passes';
import { queueSidecarTask, readSidecar, sidecarFromMedia, writeSidecar } from '$lib/server/media/sidecar';
import {
	retentionCapBytes,
	isLegacyStemRef,
	planRecompress,
	recompressLegacyStems,
	planEviction,
	evictionCandidates,
	evictDerived,
	evictSong,
	forgetEvicted,
	derivedBytesOf,
	derivedBytesOfAll,
	derivedRefsOf,
	editRefsByMedia,
	ffmpegTranscoder,
	fsyncPath,
	transcodeDiagnostics,
	type RetentionStore
} from '$lib/server/media/retention';
import { assignParams } from '$lib/server/jobs/dispatch';
import { thumbRef } from '$lib/server/media/thumbs';
import { LocalMediaStore } from '$lib/server/media/store';
import { ObjectMediaStore } from '$lib/server/media/object-store';
import { fakeS3 } from './fake-s3';

/** The volume under MEDIA_DIR, which each test points at its own temp dir. */
const local = new LocalMediaStore();

const media = (id: string, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'r-' + id,
	title: 't-' + id,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.m4a`,
	...over
});

let root: string;
let saved: string | undefined;

beforeEach(() => {
	saved = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-ret-'));
	process.env.MEDIA_DIR = root;
	mkdirSync(join(root, 'derived', 'stems'), { recursive: true });
});
afterEach(() => {
	if (saved === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = saved;
	rmSync(root, { recursive: true, force: true });
});

const put = (rel: string, bytes: number) => writeFileSync(join(root, ...rel.split('/')), Buffer.alloc(bytes, 1));

describe('retentionCapBytes', () => {
	it('is unset by default — a party box must not silently delete', () => {
		expect(retentionCapBytes({})).toBeNull();
		expect(retentionCapBytes({ ENCORE_MEDIA_MAX_GB: '' })).toBeNull();
	});

	it('parses gigabytes, and rejects nonsense rather than guessing', () => {
		expect(retentionCapBytes({ ENCORE_MEDIA_MAX_GB: '2' })).toBe(2_000_000_000);
		expect(retentionCapBytes({ ENCORE_MEDIA_MAX_GB: '0.5' })).toBe(500_000_000);
		expect(retentionCapBytes({ ENCORE_MEDIA_MAX_GB: 'lots' })).toBeNull();
		expect(retentionCapBytes({ ENCORE_MEDIA_MAX_GB: '-4' })).toBeNull();
		expect(retentionCapBytes({ ENCORE_MEDIA_MAX_GB: '0' })).toBeNull();
	});
});

describe('legacy-format detection', () => {
	it('flags UNCOMPRESSED artifacts only', () => {
		expect(isLegacyStemRef('derived/stems/a-instrumental.wav')).toBe(true);
		expect(isLegacyStemRef(undefined)).toBe(false);
	});

	it('does NOT flag a lossy stem for "upgrade" to lossless — that would be actively harmful', () => {
		// A rule of "anything not the current format" would have transcoded every .m4a to FLAC, which cannot
		// recover what AAC discarded: a ~4x larger file containing identical audio. An upgrade means re-processing.
		expect(isLegacyStemRef('derived/stems/a-instrumental.m4a')).toBe(false);
		expect(isLegacyStemRef('derived/stems/a-instrumental.flac')).toBe(false);
		expect(planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.m4a' })])).toEqual([]);
	});

	it('plans both stems of a legacy process, since they were produced together', () => {
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' }), media('b')]);
		expect(targets).toHaveLength(2); // only 'a'; 'b' is already current
		expect(targets.map((t) => t.kind).sort()).toEqual(['instrumental', 'vocals']);
		expect(targets.find((t) => t.kind === 'vocals')!.from).toBe('derived/stems/a-vocals.wav');
		expect(targets.find((t) => t.kind === 'instrumental')!.to).toBe('derived/stems/a-instrumental.flac');
	});
});

describe('recompressLegacyStems', () => {
	const fakeTranscode =
		(ratio = 0.1) =>
		async (from: string, to: string) => {
			writeFileSync(to, Buffer.alloc(Math.max(1, Math.floor(readFileSync(from).length * ratio)), 2));
			return true;
		};

	it('shrinks in place, deletes the legacy file and reports the new ref', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		put('derived/stems/a-vocals.wav', 1000);
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);

		const res = await recompressLegacyStems(targets, fakeTranscode());
		expect(res.converted).toBe(2);
		expect(res.bytesBefore).toBe(2000);
		expect(res.bytesAfter).toBe(200);
		expect(res.newRefs.get('a')).toBe('derived/stems/a-instrumental.flac');
		expect(existsSync(join(root, 'derived/stems/a-instrumental.flac'))).toBe(true);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(false); // reclaimed
	});

	it('tells the caller of each swap while the old file is still there, so a ref never names a deleted file (#5509)', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		put('derived/stems/a-vocals.wav', 1000);
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);
		const seen: [string, boolean, boolean][] = [];
		await recompressLegacyStems(targets, fakeTranscode(), (t) =>
			seen.push([t.kind, existsSync(join(root, t.from)), existsSync(join(root, t.to))])
		);
		expect(seen.sort()).toEqual([
			['instrumental', true, true],
			['vocals', true, true]
		]);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(false);
	});

	it('KEEPS the legacy file when the transcode fails — a large file beats a broken one', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);
		const res = await recompressLegacyStems(targets, async () => false);
		expect(res.failed).toBeGreaterThan(0);
		expect(res.converted).toBe(0);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(true); // still playable
	});

	it('never leaves a truncated artifact where a player would find it', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);
		// a transcoder that "succeeds" but writes nothing
		await recompressLegacyStems(targets, async (_f, to) => {
			writeFileSync(to, Buffer.alloc(0));
			return true;
		});
		expect(existsSync(join(root, 'derived/stems/a-instrumental.flac'))).toBe(false);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(true);
	});

	it('encodes into a part file, so a crash mid-encode leaves nothing at the final path (#5522)', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);
		const flac = join(root, 'derived/stems/a-instrumental.flac');
		const handed: string[] = [];
		// The process dies after half the bytes: what it wrote is not where the next boot looks.
		await recompressLegacyStems(targets, async (_f, to) => {
			handed.push(to);
			writeFileSync(to, Buffer.alloc(10, 2));
			throw new Error('killed');
		});
		expect(handed).toEqual([join(root, 'derived/stems/a-instrumental.part.flac')]);
		expect(existsSync(flac)).toBe(false);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(true);
	});

	it("re-encodes a WAV beside a crashed encode's truncated FLAC rather than trusting it (#5522)", async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		put('derived/stems/a-instrumental.flac', 3); // an older build's half-written encode
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);
		const res = await recompressLegacyStems(targets, fakeTranscode());
		expect(res.converted).toBe(1);
		expect(readFileSync(join(root, 'derived/stems/a-instrumental.flac')).length).toBe(100);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(false);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.part.flac'))).toBe(false);
	});

	it('keeps the WAV when the rename fails, as when the song was deleted mid-encode (#5525)', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);
		mkdirSync(join(root, 'derived/stems/a-instrumental.flac')); // a rename onto a directory fails
		const swapped: string[] = [];
		const res = await recompressLegacyStems(targets, fakeTranscode(), (t) => swapped.push(t.kind));
		expect(res.failed).toBe(1);
		expect(res.newRefs.has('a')).toBe(false);
		expect(swapped).toEqual([]);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(true);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.part.flac'))).toBe(false);
	});

	it('flushes the part file before the rename and its folder after, so a power loss keeps whole data (#5525)', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);
		const part = join(root, 'derived/stems/a-instrumental.part.flac');
		const flac = join(root, 'derived/stems/a-instrumental.flac');
		const steps: string[] = [];
		const opened = new Map<number, string>();
		const realOpen = fs.openSync;
		const open = spyOn(fs, 'openSync').mockImplementation(((path: string, flags: string) => {
			const fd = realOpen(path, flags);
			opened.set(fd, path);
			return fd;
		}) as typeof fs.openSync);
		const sync = spyOn(fs, 'fsyncSync').mockImplementation(((fd: number) => {
			steps.push(`fsync ${opened.get(fd)} ${existsSync(flac) ? 'renamed' : 'not renamed'}`);
		}) as typeof fs.fsyncSync);
		try {
			await recompressLegacyStems(targets, fakeTranscode());
		} finally {
			open.mockRestore();
			sync.mockRestore();
		}
		expect(steps).toEqual([`fsync ${part} not renamed`, `fsync ${join(root, 'derived/stems')} renamed`]);
	});

	it('a folder or file the platform cannot fsync is not an error', () => {
		expect(() => fsyncPath(join(root, 'no-such-file'))).not.toThrow();
		expect(() => fsyncPath(join(root, 'derived/stems'))).not.toThrow();
	});

	it('is idempotent — a second run converts nothing but still reports the ref', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		const targets = planRecompress([media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav' })]);
		await recompressLegacyStems(targets, fakeTranscode());
		const again = await recompressLegacyStems(targets, fakeTranscode());
		expect(again.converted).toBe(0);
		expect(again.newRefs.get('a')).toBe('derived/stems/a-instrumental.flac');
	});

	it('reports the vocals ref it moved, so a vocalsRef on the deleted .wav follows it (#4781)', async () => {
		put('derived/stems/a-instrumental.wav', 1000);
		put('derived/stems/a-vocals.wav', 1000);
		const targets = planRecompress([
			media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav', vocalsRef: 'derived/stems/a-vocals.wav' })
		]);
		const res = await recompressLegacyStems(targets, fakeTranscode());
		expect(existsSync(join(root, 'derived/stems/a-vocals.wav'))).toBe(false);
		expect(res.newVocalsRefs.get('a')).toEqual({
			from: 'derived/stems/a-vocals.wav',
			to: 'derived/stems/a-vocals.flac'
		});
	});

	it('repairs a song an earlier run left with its vocalsRef on the deleted .wav (#4781)', async () => {
		put('derived/stems/a-instrumental.flac', 100);
		put('derived/stems/a-vocals.flac', 100);
		const broken = media('a', {
			instrumentalRef: 'derived/stems/a-instrumental.flac',
			vocalsRef: 'derived/stems/a-vocals.wav'
		});
		const targets = planRecompress([broken]);
		expect(targets).toEqual([
			{ mediaId: 'a', from: 'derived/stems/a-vocals.wav', to: 'derived/stems/a-vocals.flac', kind: 'vocals' }
		]);
		const res = await recompressLegacyStems(targets, fakeTranscode());
		expect(res.converted).toBe(0);
		expect(res.newVocalsRefs.get('a')?.to).toBe('derived/stems/a-vocals.flac');
	});
});

describe('planEviction', () => {
	const c = (id: string, bytes: number, age: number) => ({ mediaId: id, derivedBytes: bytes, lastUsedAt: age });

	it('evicts nothing when there is no cap', () => {
		expect(planEviction([c('a', 1e9, 1)], null)).toEqual([]);
	});

	it('evicts nothing when under the cap', () => {
		expect(planEviction([c('a', 100, 1), c('b', 100, 2)], 1000)).toEqual([]);
	});

	it('evicts least-recently-used first, and stops as soon as it fits', () => {
		// 300 total, cap 150 → must free 150. Oldest is 'old' (100), then 'mid' (100) → 100 left, fits.
		const out = planEviction([c('new', 100, 300), c('mid', 100, 200), c('old', 100, 100)], 150);
		expect(out).toEqual(['old', 'mid']);
		expect(out).not.toContain('new'); // the freshest survives
	});

	it('skips songs with nothing to reclaim rather than counting them as progress', () => {
		const out = planEviction([c('empty', 0, 1), c('big', 1000, 2)], 100);
		expect(out).toEqual(['big']);
	});

	it('NEVER evicts a protected id — the playing or queued song survives even as the LRU candidate', () => {
		// 'old' is least-recently-used and would be evicted first, but it is the currently-playing (or queued)
		// song and a pure-LRU plan would strip it mid-party. The exclusion is enforced HERE so no caller can
		// forget it; it falls through to 'mid' to make the same room.
		const out = planEviction([c('new', 100, 300), c('mid', 100, 200), c('old', 100, 100)], 150, new Set(['old']));
		expect(out).not.toContain('old'); // protected, though it is the oldest
		expect(out).toEqual(['mid', 'new']); // freed 200 ≥ the 150 needed, oldest-first among the rest
	});

	it('does not evict a protected id even when nothing else can be freed', () => {
		// Only 'live' has bytes and it is protected — the plan reclaims nothing rather than touching it.
		expect(planEviction([c('live', 1000, 1)], 100, new Set(['live']))).toEqual([]);
	});
});

describe('the eviction pass: a save counts as use (proposal 36)', () => {
	const song = (id: string) => ({ id, source: 'youtube' as const, sourceRef: `ref-${id}` });
	const sides: Record<string, { library: { lastPlayedAt: number | null; addedAt?: number; keep?: boolean } }> = {
		saved: { library: { lastPlayedAt: 100 } },
		played: { library: { lastPlayedAt: 500 } },
		kept: { library: { lastPlayedAt: 50, keep: true } },
		fresh: { library: { lastPlayedAt: null, addedAt: 300 } }
	};
	const ready = ['saved', 'played', 'kept', 'fresh'].map(song);
	const read = async (id: string) => sides[id] ?? null;

	it('takes the later of the last play and the latest save, so a saved song outlives a newer unsaved one', async () => {
		const savedAt = new Map([['youtube\u0000ref-saved', 900]]);
		const { candidates, kept, keptBytes } = await evictionCandidates(ready, [10, 10, 10, 10], savedAt, read);
		expect(candidates.map((c) => [c.mediaId, c.lastUsedAt])).toEqual([
			['saved', 900],
			['played', 500],
			['kept', 50],
			['fresh', 300]
		]);
		expect([...kept]).toEqual(['kept']);
		expect(keptBytes).toBe(10);
		// Room for one: the kept song stays and the least recently used of the rest go, the saved one last.
		expect(planEviction(candidates, 20, kept)).toEqual(['fresh', 'played']);
	});

	it('without the save, the same song is the first to go', async () => {
		const { candidates, kept } = await evictionCandidates(ready, [10, 10, 10, 10], new Map(), read);
		expect(planEviction(candidates, 20, kept)).toEqual(['saved', 'fresh']);
	});
});

describe('evictDerived', () => {
	it('removes every derived artifact and reports the bytes', async () => {
		put('derived/stems/a-instrumental.m4a', 500);
		put('derived/stems/a-vocals.m4a', 400);
		const m = media('a');

		expect(await derivedBytesOf(m, local)).toBe(900);
		const { removed, bytes } = await evictDerived(m, local);
		expect(bytes).toBe(900);
		expect(removed.length).toBe(2);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.flac'))).toBe(false);
	});

	it("counts and frees a re-encode's part files, which a hard kill can leave (#5525)", async () => {
		put('derived/stems/a-instrumental.m4a', 500);
		put('derived/stems/a-instrumental.part.flac', 40);
		put('derived/stems/a-vocals.part.flac', 30);
		const m = media('a');

		expect(await derivedBytesOf(m, local)).toBe(570);
		expect((await evictDerived(m, local)).bytes).toBe(570);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.part.flac'))).toBe(false);
		expect(existsSync(join(root, 'derived/stems/a-vocals.part.flac'))).toBe(false);
	});

	it("keeps a host's fix, so the remake re-times from it rather than from scratch (#1199)", async () => {
		mkdirSync(join(root, 'derived', 'lyrics'), { recursive: true });
		put('derived/stems/a-instrumental.m4a', 500);
		put('derived/lyrics/a-asr-word.json', 30);
		put('derived/lyrics/a-edit-r2.json', 20);
		const fix = 'derived/lyrics/a-edit-r2.json';
		const candidates = [{ ref: 'derived/lyrics/a-asr-word.json' }, { ref: fix }] as Media['lyricsCandidates'];
		const m = media('a', {
			lyricsRef: fix,
			lyricsOverrideRef: fix,
			lyricsOverrideText: 'the words',
			lyricsCandidates: candidates
		});

		expect(await derivedBytesOf(m, local)).toBe(530); // the plan counts only what eviction frees
		expect((await evictDerived(m, local)).bytes).toBe(530);
		expect(existsSync(join(root, fix))).toBe(true);
		expect(existsSync(join(root, 'derived/lyrics/a-asr-word.json'))).toBe(false);
		// A picked candidate (no pasted words) is the worker's own output, made again with the song.
		put('derived/lyrics/b-x.json', 10);
		const picked = media('b', { lyricsRef: 'derived/lyrics/b-x.json', lyricsOverrideRef: 'derived/lyrics/b-x.json' });
		expect((await evictDerived(picked, local)).bytes).toBe(10);
	});

	it('sweeps every other fix document of the song by id, even one nothing names (#1238 review)', async () => {
		mkdirSync(join(root, 'derived', 'lyrics'), { recursive: true });
		const fix = 'derived/lyrics/a-edit-r3.json';
		// r1 was replaced by Undo on an evicted song, so nothing names it; r2 is still a candidate.
		for (const ref of ['a-edit-r1', 'a-edit-r2', 'a-edit-r3', 'a-edit-rx', 'ab-edit-r1', 'b-edit-r1']) {
			put(`derived/lyrics/${ref}.json`, 10);
		}
		const candidates = [{ ref: 'derived/lyrics/a-edit-r2.json' }, { ref: fix }] as Media['lyricsCandidates'];
		const m = media('a', {
			lyricsRef: fix,
			lyricsOverrideRef: fix,
			lyricsOverrideText: 'w',
			lyricsCandidates: candidates
		});
		put('derived/stems/a-instrumental.m4a', 500);

		expect(await derivedBytesOf(m, local)).toBe(520);
		expect((await evictDerived(m, local)).removed.sort()).toEqual([
			'derived/lyrics/a-edit-r1.json',
			'derived/lyrics/a-edit-r2.json',
			'derived/stems/a-instrumental.m4a'
		]);
		const left = ['a-edit-r3', 'a-edit-rx', 'ab-edit-r1', 'b-edit-r1'];
		for (const ref of left) expect(existsSync(join(root, `derived/lyrics/${ref}.json`))).toBe(true);

		// A fix pinned by ref with no pasted words (an API pick of an old fix) keeps its document too.
		put('derived/lyrics/a-edit-r1.json', 10);
		const pick = media('a', { lyricsOverrideRef: 'derived/lyrics/a-edit-r1.json', lyricsOverrideText: undefined });
		expect((await evictDerived(pick, local)).removed).toEqual(['derived/lyrics/a-edit-r3.json']);
		// With no fix in force (Back to automatic), none is kept.
		const auto = media('a', { lyricsOverrideRef: undefined, lyricsOverrideText: undefined });
		expect((await evictDerived(auto, local)).removed).toEqual(['derived/lyrics/a-edit-r1.json']);
	});

	it("reads a pass's one listing, grouped by song, instead of listing the folder for each song", async () => {
		mkdirSync(join(root, 'derived', 'lyrics'), { recursive: true });
		for (const ref of ['a-edit-r1', 'a-edit-r2', 'b-edit-r1', 'a-edit-rx', 'a-asr-word']) {
			put(`derived/lyrics/${ref}.json`, 10);
		}
		const edits = await editRefsByMedia(local);
		expect(Object.fromEntries([...edits].map(([id, refs]) => [id, [...refs].sort()]))).toEqual({
			a: ['derived/lyrics/a-edit-r1.json', 'derived/lyrics/a-edit-r2.json'],
			b: ['derived/lyrics/b-edit-r1.json']
		});
		// A file written after the listing is not seen, so the count read the listing, not the folder.
		put('derived/lyrics/a-edit-r3.json', 10);
		expect(await derivedBytesOf(media('a'), local, edits)).toBe(20);
		expect(await derivedBytesOf(media('a'), local)).toBe(30);
		expect((await evictDerived(media('a'), local, edits)).removed.sort()).toEqual([
			'derived/lyrics/a-edit-r1.json',
			'derived/lyrics/a-edit-r2.json'
		]);
	});

	it('an evicted song with a host fix still names it among the refs a delete unlinks (#1238 review)', () => {
		const fix = 'derived/lyrics/a-edit-r2.json';
		const candidates = [{ ref: 'derived/lyrics/a-asr-word.json' }, { ref: fix }] as Media['lyricsCandidates'];
		const m = media('a', {
			lyricsRef: fix,
			lyricsOverrideRef: fix,
			lyricsOverrideText: 'the words',
			lyricsCandidates: candidates
		});
		expect(derivedRefsOf(m)).toContain(fix); // before eviction, a delete removes it
		forgetEvicted(m, { supersedeForRerun: () => {} } as never);
		expect(derivedRefsOf(m)).toContain(fix);
	});

	it('counts the vocals stem under the CURRENT extensions, not just when they happen to match', async () => {
		// The modern layout is BOTH stems FLAC, so `vocalsKey` and the ext-blind "-instrumental."→"-vocals." swap
		// both resolve. derivedBytesOf feeds planEviction's cap comparison, so undercounting means retention
		// concludes there is nothing to reclaim while the volume is genuinely over budget.
		put('derived/stems/a-instrumental.flac', 500);
		put('derived/stems/a-vocals.flac', 400);
		const m = media('a', { instrumentalRef: 'derived/stems/a-instrumental.flac' });

		expect(await derivedBytesOf(m, local)).toBe(900); // and NOT 500
		// the plan and the eviction must agree, or the plan cannot predict what it frees
		expect((await evictDerived(m, local)).bytes).toBe(900);
	});

	it('counts an INTERIM process (flac instrumental + m4a vocals) via the stored m.vocalsRef', async () => {
		// Both `vocalsKey` and the ext-blind swap derive `-vocals.flac`, so neither names the interim `.m4a`
		// vocals stem a process actually left on disk. The ONLY thing that still counts it is the STORED
		// `m.vocalsRef`; deleting it from derivedRefsOf reds this at 500, proving the stored ref is load-bearing.
		put('derived/stems/a-instrumental.flac', 500);
		put('derived/stems/a-vocals.m4a', 400);
		const m = media('a', {
			instrumentalRef: 'derived/stems/a-instrumental.flac',
			vocalsRef: 'derived/stems/a-vocals.m4a'
		});

		expect(await derivedBytesOf(m, local)).toBe(900); // and NOT 500 — only m.vocalsRef counts the.m4a vocals here
		expect((await evictDerived(m, local)).bytes).toBe(900);
	});

	it('NEVER touches audio/ or meta/ — those are the unrecoverable classes', async () => {
		mkdirSync(join(root, 'audio'), { recursive: true });
		mkdirSync(join(root, 'meta'), { recursive: true });
		put('audio/a.webm', 900);
		put('meta/a.json', 50);
		put('derived/stems/a-instrumental.m4a', 500);

		await evictDerived(media('a'), local);
		expect(existsSync(join(root, 'audio/a.webm'))).toBe(true); // cannot be re-acquired
		expect(existsSync(join(root, 'meta/a.json'))).toBe(true); // IS the library
		expect(existsSync(join(root, 'derived/stems/a-instrumental.flac'))).toBe(false);
	});

	it("counts and evicts a fetched song's kept original with its captions: both come back from the URL", async () => {
		mkdirSync(join(root, 'audio'), { recursive: true });
		mkdirSync(join(root, 'derived/captions/captions'), { recursive: true });
		put('audio/a.webm', 900);
		put('derived/captions/captions/a.captions.vtt', 30);
		put('derived/stems/a-instrumental.m4a', 500);
		const m = media('a', { originalRef: 'audio/a.webm', originalBytes: 900 });

		expect(await derivedBytesOf(m, local)).toBe(1430);
		expect((await evictDerived(m, local)).bytes).toBe(1430);
		expect(existsSync(join(root, 'audio/a.webm'))).toBe(false);
		expect(existsSync(join(root, 'derived/captions/captions/a.captions.vtt'))).toBe(false);
	});

	it("never evicts an upload's original, even one named as a kept ref", async () => {
		mkdirSync(join(root, 'audio'), { recursive: true });
		put('audio/a.webm', 900);
		const m = media('a', { source: 'local', sourceRef: 'library/a.flac', originalRef: 'audio/a.webm' });

		await evictDerived(m, local);
		expect(existsSync(join(root, 'audio/a.webm'))).toBe(true);
	});

	it('is safe on a song with no artifacts on disk', async () => {
		expect(await evictDerived(media('ghost'), local)).toEqual({ removed: [], bytes: 0 });
	});

	it('deletes and counts ALL lyrics-candidate JSONs, not just the chosen lyricsRef (§3)', async () => {
		// A song carries one lyrics JSON per text source, all retained in m.lyricsCandidates, and `lyricsRef` is
		// only the CHOSEN one. Listing it alone saw 1 of N: the other N-1 were never counted toward the cap and,
		// worse, never deleted on eviction, orphaning them on disk permanently.
		mkdirSync(join(root, 'derived', 'lyrics'), { recursive: true });
		put('derived/stems/a-instrumental.flac', 500);
		put('derived/lyrics/a-chosen.json', 200);
		put('derived/lyrics/a-alt1.json', 150);
		put('derived/lyrics/a-alt2.json', 120);
		const m = media('a', {
			instrumentalRef: 'derived/stems/a-instrumental.flac',
			lyricsRef: 'derived/lyrics/a-chosen.json',
			lyricsCandidates: [
				{
					ref: 'derived/lyrics/a-chosen.json',
					textSource: 'lrclib',
					timing: 'word',
					textConfidence: 'high',
					createdAt: 1
				},
				{
					ref: 'derived/lyrics/a-alt1.json',
					textSource: 'captions',
					timing: 'line',
					textConfidence: 'medium',
					createdAt: 2
				},
				{ ref: 'derived/lyrics/a-alt2.json', textSource: 'asr', timing: 'word', textConfidence: 'low', createdAt: 3 }
			]
		});

		// 500 instrumental + 200 + 150 + 120 across the three candidate JSONs = 970
		expect(await derivedBytesOf(m, local)).toBe(970); // and NOT 700 (chosen only)
		const { removed, bytes } = await evictDerived(m, local);
		expect(bytes).toBe(970);
		// every lyrics candidate file is gone, not just the chosen one
		expect(existsSync(join(root, 'derived/lyrics/a-chosen.json'))).toBe(false);
		expect(existsSync(join(root, 'derived/lyrics/a-alt1.json'))).toBe(false);
		expect(existsSync(join(root, 'derived/lyrics/a-alt2.json'))).toBe(false);
		expect(new Set(removed)).toEqual(
			new Set([
				'derived/stems/a-instrumental.flac',
				'derived/lyrics/a-chosen.json',
				'derived/lyrics/a-alt1.json',
				'derived/lyrics/a-alt2.json'
			])
		);
	});

	it('counts AND evicts the retained raw caption track the cap claims to bound', async () => {
		// Eviction is ref-driven and derivedRefsOf enumerated no raw-caption key, so derivedBytesOf undercounted
		// and evictDerived orphaned the file on disk PERMANENTLY. The worker writes it to
		// derived/captions/<kind>/<id>.captions.<ext> keyed per media id with no ref stored on Media, so
		// derivedRefsOf enumerates CAPTION_KINDS × KNOWN_CAPTION_EXTS via rawCaptionKey instead.
		mkdirSync(join(root, 'derived', 'captions', 'captions'), { recursive: true });
		mkdirSync(join(root, 'derived', 'captions', 'auto-captions'), { recursive: true });
		put('derived/stems/a-instrumental.flac', 500);
		put('derived/captions/captions/a.captions.vtt', 70); // authored,.vtt
		put('derived/captions/auto-captions/a.captions.srt', 90); // machine,.srt (both known exts covered)
		const m = media('a', { instrumentalRef: 'derived/stems/a-instrumental.flac' });

		expect(await derivedBytesOf(m, local)).toBe(660); // 500 + 70 + 90, and NOT 500 (raw caption tracks omitted)
		const { removed, bytes } = await evictDerived(m, local);
		expect(bytes).toBe(660);
		// the retained raw tracks are actually reclaimed, not orphaned
		expect(existsSync(join(root, 'derived/captions/captions/a.captions.vtt'))).toBe(false);
		expect(existsSync(join(root, 'derived/captions/auto-captions/a.captions.srt'))).toBe(false);
		expect(new Set(removed)).toEqual(
			new Set([
				'derived/stems/a-instrumental.flac',
				'derived/captions/captions/a.captions.vtt',
				'derived/captions/auto-captions/a.captions.srt'
			])
		);
	});

	it('counts AND evicts the kept music video and its brightness (proposal 31)', async () => {
		mkdirSync(join(root, 'derived', 'video'), { recursive: true });
		put('derived/stems/a-instrumental.flac', 500);
		put('derived/video/a.mp4', 300);
		put('derived/video/a.json', 20);
		const m = media('a', { instrumentalRef: 'derived/stems/a-instrumental.flac' });

		expect(await derivedBytesOf(m, local)).toBe(820);
		expect((await evictDerived(m, local)).bytes).toBe(820);
		expect(existsSync(join(root, 'derived/video/a.mp4'))).toBe(false);
		expect(existsSync(join(root, 'derived/video/a.json'))).toBe(false);
	});

	it("counts AND evicts the song's colours (proposal 31)", async () => {
		mkdirSync(join(root, 'derived', 'visual'), { recursive: true });
		put('derived/stems/a-instrumental.flac', 500);
		put('derived/visual/a.json', 12);
		const m = media('a', { instrumentalRef: 'derived/stems/a-instrumental.flac' });

		expect(await derivedBytesOf(m, local)).toBe(512);
		expect((await evictDerived(m, local)).bytes).toBe(512);
		expect(existsSync(join(root, 'derived/visual/a.json'))).toBe(false);
	});

	it('counts AND evicts the proxied cover image the cap claims to bound (XR-MED-03, #1469)', async () => {
		const url = 'https://i.ytimg.com/vi/abc/hqdefault.jpg';
		mkdirSync(join(root, 'derived', 'thumbs'), { recursive: true });
		put('derived/stems/a-instrumental.flac', 500);
		put(thumbRef(url), 40);
		const m = media('a', { instrumentalRef: 'derived/stems/a-instrumental.flac', thumbnail: url });

		expect(derivedRefsOf(m)).toContain(thumbRef(url));
		expect(await derivedBytesOf(m, local)).toBe(540);
		expect((await evictDerived(m, local)).bytes).toBe(540);
		expect(existsSync(join(root, thumbRef(url)))).toBe(false);
	});
});

// #3976: with MEDIA_STORE=object the made files are in a bucket, so the count and the eviction read it, not the disk.
describe('eviction over an object store', () => {
	it('counts and frees the song’s files in the bucket, a fix document found by listing it, and no other song’s', async () => {
		const s3 = fakeS3();
		const bucket = new ObjectMediaStore(s3, { prefix: 'encore/' });
		const putObject = (ref: string, n: number) => bucket.put(ref, new Uint8Array(n));
		await putObject('derived/stems/a-instrumental.flac', 500);
		await putObject('derived/stems/a-vocals.flac', 400);
		await putObject('derived/lyrics/a-edit-r1.json', 10); // named nowhere
		await putObject('derived/stems/b-instrumental.flac', 300);
		const m = media('a', { instrumentalRef: 'derived/stems/a-instrumental.flac' });

		expect(await derivedBytesOf(m, bucket)).toBe(910);
		expect(await derivedBytesOfAll([m], bucket)).toEqual([910]);
		const { removed, bytes } = await evictDerived(m, bucket);
		expect(bytes).toBe(910);
		expect(removed.sort()).toEqual([
			'derived/lyrics/a-edit-r1.json',
			'derived/stems/a-instrumental.flac',
			'derived/stems/a-vocals.flac'
		]);
		expect([...s3.store.keys()]).toEqual(['encore/derived/stems/b-instrumental.flac']);
	});

	it('evictSong forgets the files on the row before it deletes them from the bucket', async () => {
		const s3 = fakeS3();
		const bucket = new ObjectMediaStore(s3, { prefix: 'encore/' });
		await bucket.put('derived/stems/a-instrumental.flac', new Uint8Array(500));
		const m = media('a', { instrumentalRef: 'derived/stems/a-instrumental.flac' });
		const seen: [string | undefined, number][] = [];
		const freed = await evictSong(m, {
			jobs: { supersedeForRerun: () => false },
			upsert: (row) => void seen.push([row.instrumentalRef, s3.store.size]),
			store: bucket,
			edits: new Map()
		});
		expect(freed).toBe(500);
		// The row was persisted unmade while the stem was still in the bucket: nothing plays a half-deleted song.
		expect(seen).toEqual([[undefined, 1]]);
		expect(s3.store.size).toBe(0);
	});

	it("evictSong deletes a fetched song's original before anything else, so a re-fetch's download is not the one removed", async () => {
		const bucket = new ObjectMediaStore(fakeS3(), { prefix: 'encore/' });
		await bucket.put('derived/stems/a-instrumental.flac', new Uint8Array(500));
		await bucket.put('derived/lyrics/a.json', new Uint8Array(10));
		await bucket.put('audio/a.webm', new Uint8Array(900));
		const deleted: string[] = [];
		const spy = {
			size: (ref: string) => bucket.size(ref),
			list: (prefix: string) => bucket.list(prefix),
			delete: (ref: string) => (deleted.push(ref), bucket.delete(ref))
		};
		const m = media('a', {
			instrumentalRef: 'derived/stems/a-instrumental.flac',
			lyricsRef: 'derived/lyrics/a.json',
			originalRef: 'audio/a.webm'
		});
		const freed = await evictSong(m, {
			jobs: { supersedeForRerun: () => false },
			upsert: () => {},
			store: spy,
			edits: new Map()
		});
		expect(freed).toBe(1410);
		expect(deleted[0]).toBe('audio/a.webm');
		expect(deleted.sort()).toEqual(['audio/a.webm', 'derived/lyrics/a.json', 'derived/stems/a-instrumental.flac']);
	});
});

describe('forgetEvicted (what the boot eviction pass clears on the row)', () => {
	const noJobs = { supersedeForRerun: () => false };
	it("clears a fetched song's kept original with its stems and lyrics, so the next process uses the URL", () => {
		const m = media('a', { originalRef: 'audio/a.webm', originalBytes: 900, lyricsRef: 'derived/lyrics/a.json' });
		forgetEvicted(m, noJobs);
		expect(m).toMatchObject({ originalRef: undefined, originalBytes: undefined, instrumentalRef: undefined });
		expect(m.lyricsRef).toBeUndefined();
		expect(m.stemStatus).toBe('none');
		expect(assignParams('align', m).fetcher).toBe('ytdlp');
		expect(assignParams('align', m).remoteUri).toBeUndefined();
	});

	it("keeps an upload's own original, which eviction never deletes", () => {
		const m = media('a', { source: 'local', sourceRef: 'library/a.flac', originalRef: 'audio/a.webm' });
		forgetEvicted(m, noJobs);
		expect(m.originalRef).toBe('audio/a.webm');
	});
});

describe("the boot pass 'derived eviction' (boot-passes.ts)", () => {
	let cap: string | undefined;
	beforeEach(() => {
		cap = process.env.ENCORE_MEDIA_MAX_GB;
		// Room for two of the three 1,000-byte songs below.
		process.env.ENCORE_MEDIA_MAX_GB = '0.000002';
	});
	afterEach(() => {
		if (cap === undefined) delete process.env.ENCORE_MEDIA_MAX_GB;
		else process.env.ENCORE_MEDIA_MAX_GB = cap;
	});

	/** Songs a (queued), b (saved first of the other two) and c, 1,000 bytes of stems each, and the pass over them. */
	function library(remaking: string[] = []) {
		const songs = ['a', 'b', 'c'].map((id) => (put(`derived/stems/${id}-instrumental.m4a`, 1000), media(id)));
		const upserted: Media[] = [];
		const published: ServerEvent[] = [];
		const savedAt = new Map(songs.map((m, i) => [`youtube\u0000${m.sourceRef}`, i + 1]));
		const pass = bootPasses({
			mediaById: new Map(songs.map((m) => [m.id, m])),
			mediaRepo: { listReady: () => songs, upsert: (m: Media) => void upserted.push({ ...m }) } as never,
			jobs: {
				supersedeForRerun: () => false,
				findLive: () => null,
				mediaWithUnfinishedJob: (types: readonly string[]) => new Set(types.includes('stems-remake') ? remaking : [])
			} as never,
			playlists: { lastAddedByOrigin: () => savedAt } as never,
			store: local,
			loudness: (() => null) as never,
			queued: () => [{ mediaId: 'a' }],
			scanLocalLibrary: async () => {},
			restored: () => {},
			publish: (e) => void published.push(e),
			roomSync: () => ({}) as ServerEvent,
			dispatch: () => {}
		}).find((t) => t.name === 'derived eviction')!;
		const onDisk = (id: string) => existsSync(join(root, 'derived', 'stems', `${id}-instrumental.m4a`));
		return { songs, pass, upserted, published, onDisk };
	}

	it('evicts the least recently saved song no queued entry holds, persists it unmade, and tells the phones', async () => {
		const { pass, upserted, published, onDisk } = library();
		await pass.run();
		expect(['a', 'b', 'c'].map(onDisk)).toEqual([true, false, true]);
		expect(upserted.map((m) => [m.id, m.stemStatus, m.instrumentalRef])).toEqual([['b', 'none', undefined]]);
		expect(published).toEqual([{ type: 'media:status', mediaId: 'b', status: 'canceled', pct: 0 }]);
	});

	it('spares a song with a Make it again still to run, and the next one goes instead (#4786)', async () => {
		const { pass, onDisk } = library(['b']);
		await pass.run();
		expect(['a', 'b', 'c'].map(onDisk)).toEqual([true, true, false]);
	});

	it('plans from a Keep still queued behind its write: the kept song stays and the next one goes instead', async () => {
		const { songs, pass, onDisk } = library();
		await writeSidecar(sidecarFromMedia(songs[1]!, 0));
		// A Keep tapped just before boot, its write not landed yet.
		void queueSidecarTask('b', async () => {
			await Bun.sleep(30);
			const s = (await readSidecar('b'))!;
			await writeSidecar({ ...s, library: { ...s.library, keep: true } });
		});
		await pass.run();
		expect(['a', 'b', 'c'].map(onDisk)).toEqual([true, true, false]);
	});
});

describe("the boot pass 'recompress legacy stems' while a room is up (#5509)", () => {
	let bin: string | undefined;
	beforeEach(() => {
		bin = process.env.FFMPEG_BIN;
		// A fake ffmpeg that marks it has started, then holds while $root/hold exists, then writes the output.
		const fake = join(root, 'held-ffmpeg.sh');
		writeFileSync(
			fake,
			[
				'#!/usr/bin/env bash',
				`touch "${root}/started"`,
				`while [ -e "${root}/hold" ]; do sleep 0.02; done`,
				'printf "FLACfake" > "${@: -1}"',
				''
			].join('\n')
		);
		_chmodSync(fake, 0o755);
		process.env.FFMPEG_BIN = fake;
	});
	afterEach(() => {
		if (bin === undefined) delete process.env.FFMPEG_BIN;
		else process.env.FFMPEG_BIN = bin;
	});

	function pass(onStage: string | null) {
		put('derived/stems/a-instrumental.wav', 1000);
		put('derived/stems/a-vocals.wav', 1000);
		const a = media('a', {
			instrumentalRef: 'derived/stems/a-instrumental.wav',
			vocalsRef: 'derived/stems/a-vocals.wav'
		});
		const converting = new Set<string>();
		const settled: string[] = [];
		const run = bootPasses({
			mediaById: new Map([['a', a]]),
			mediaRepo: { all: () => [a], upsert: () => {} } as never,
			jobs: {} as never,
			playlists: {} as never,
			store: local,
			loudness: (() => null) as never,
			queued: () => [],
			scanLocalLibrary: async () => {},
			restored: () => {},
			publish: () => {},
			roomSync: () => ({}) as ServerEvent,
			dispatch: () => {},
			converting,
			onStage: () => onStage,
			settled: () => void settled.push([...converting].join())
		}).find((t) => t.name === 'recompress legacy stems')!.run;
		return { a, converting, settled, run };
	}

	it('marks the song busy and keeps its WAV ref while the encode runs, then moves the ref and lets the turn start', async () => {
		const { a, converting, settled, run } = pass(null);
		writeFileSync(join(root, 'hold'), '');
		const done = run();
		while (!existsSync(join(root, 'started'))) await Bun.sleep(10);
		// Mid-encode: a turn on 'a' waits (hub's stemsBusy), and the ref still names a file that is there.
		expect([...converting]).toEqual(['a']);
		expect(a.instrumentalRef).toBe('derived/stems/a-instrumental.wav');
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(true);
		rmSync(join(root, 'hold'));
		await done;
		expect(a.instrumentalRef).toBe('derived/stems/a-instrumental.flac');
		expect(a.vocalsRef).toBe('derived/stems/a-vocals.flac');
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(false);
		// `settled` ran once the song left the busy set, so its reconcile can start the turn.
		expect(settled).toEqual(['']);
	});

	it('leaves the song on stage alone: its TV may be streaming the WAV, so it waits for the next boot', async () => {
		const { a, converting, settled, run } = pass('a');
		await run();
		expect(existsSync(join(root, 'started'))).toBe(false);
		expect(a.instrumentalRef).toBe('derived/stems/a-instrumental.wav');
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(true);
		expect(converting.size).toBe(0);
		expect(settled).toEqual([]);
	});
});

import { chmodSync, statSync as _statSync } from 'node:fs';
import { join as _join } from 'node:path';
import { candidateVocalsRefs } from '$lib/server/media/vocals-backfill';

describe("the library's byte count lets requests in (#1297)", () => {
	const songs = Array.from({ length: 150 }, (_, i) => media(`s${i}`));
	// Sizes that take a while but never give the event loop back, as a disk stat did, where a real store's I/O may: what
	// lets the request in is then the slicing alone. The stem is the only file each song has.
	const instant: RetentionStore = {
		list: async () => [],
		size: async (ref) => {
			for (const until = performance.now() + 0.05; performance.now() < until;);
			return ref.endsWith('-instrumental.m4a') ? Number(ref.match(/s(\d+)-/)![1]) % 7 : null;
		},
		delete: async () => {}
	};

	it('answers an HTTP request while a large library is still being counted, with the same totals', async () => {
		const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('ok') });
		try {
			// One song per slice, the worst a slow box can do; the request is sent before the count starts.
			let counted = false;
			const asked = fetch(`http://127.0.0.1:${server.port}/`).then((r) => r.text());
			const count = derivedBytesOfAll(songs, instant, undefined, 0).then((b) => ((counted = true), b));
			expect(await asked).toBe('ok');
			expect(counted, 'the request waited for the whole library').toBe(false);
			expect(await count).toEqual(await Promise.all(songs.map((m) => derivedBytesOf(m, instant))));

			// And the test can tell: a count that never yields answers only after the whole library.
			counted = false;
			const late = fetch(`http://127.0.0.1:${server.port}/`).then((r) => r.text());
			const whole = derivedBytesOfAll(songs, instant, undefined, Infinity).then(() => (counted = true));
			expect(await late).toBe('ok');
			expect(counted).toBe(true);
			await whole;
		} finally {
			await server.stop(true);
		}
	}, 30_000);
});

describe('§1 — evictDerived reports only bytes it actually freed', () => {
	it('counts ZERO bytes for a file it could not delete, and leaves it on disk', async () => {
		// The reachable trigger: a derived file `existsSync` can see but `rmSync` cannot dispose of. `force`
		// suppresses ENOENT only; EACCES/EPERM/EROFS/EBUSY still throw, reproduced with a non-writable parent
		// directory. Root ignores mode bits, so skip under uid 0.
		if (process.getuid?.() === 0) return; // root ignores mode bits — the throw cannot be reproduced
		put('derived/stems/a-instrumental.flac', 4096);
		const parent = _join(root, 'derived', 'stems');
		chmodSync(parent, 0o555); // read+execute, no write → unlink throws EACCES
		const warn = spyOn(console, 'warn').mockImplementation(() => {});
		try {
			const { removed, bytes } = await evictDerived(
				media('a', { instrumentalRef: 'derived/stems/a-instrumental.flac' }),
				local
			);
			// A count taken before the delete reported 4096 bytes for a file that was still on disk.
			expect(bytes).toBe(0);
			expect(removed).toEqual([]);
			expect(existsSync(_join(root, 'derived/stems/a-instrumental.flac'))).toBe(true);
			// A swallowed failure is undiagnosable: the file that stayed is named in the log.
			expect(warn.mock.calls.flat().join('\n')).toContain('a-instrumental.flac');
		} finally {
			chmodSync(parent, 0o755); // restore so afterEach can rmSync the tree
			warn.mockRestore();
		}
	});
});

describe('§2 — the vocals refs a delete reaches', () => {
	it('are the stored one and every candidate the backfill knows, for a row on any stem format', () => {
		const m = media('a', { instrumentalRef: 'derived/stems/a-instrumental.wav', vocalsRef: 'derived/x/a-v.flac' });
		expect(derivedRefsOf(m)).toEqual(expect.arrayContaining(['derived/x/a-v.flac', ...candidateVocalsRefs(m)]));
		expect(candidateVocalsRefs(m)).toContain('derived/stems/a-vocals.wav');
	});
});

// The recompress encoder must emit FLAC into the `.flac` destination it plans. The suite's fakeTranscode
// writes bytes at `to` and returns true, IGNORING the destination extension and the codec, so mutating the
// production argv to `-c:a aac` left the whole suite green. These tests point the REAL `ffmpegTranscoder`
// at a fake `ffmpeg` that records the argv it is handed, so ffmpeg need not be installed on the box.
import { chmodSync as _chmodSync } from 'node:fs';

describe('the legacy-stem recompress encoder matches its.flac destination', () => {
	// Write a fake `ffmpeg` that appends every argv it receives to $argvLog, then produces the requested
	// output file so the transcoder's success path runs. Returns the absolute path to the fake bin.
	const writeFakeFfmpeg = (argvLog: string): string => {
		const bin = join(root, 'fake-ffmpeg.sh');
		// One arg per line then a lone "---" marker terminating the invocation, which sidesteps shell quoting
		// entirely, and then the output file (the last arg) so the transcoder's success path runs.
		writeFileSync(
			bin,
			[
				'#!/usr/bin/env bash',
				'set -euo pipefail',
				`for a in "$@"; do printf '%s\\n' "$a" >> "${argvLog}"; done`,
				`printf -- '---\\n' >> "${argvLog}"`,
				'out="${@: -1}"',
				'printf "FLACfake" > "$out"',
				''
			].join('\n')
		);
		_chmodSync(bin, 0o755);
		return bin;
	};

	it('builds a FLAC encode for a.flac destination — NOT AAC (mutation-proven on the real argv)', async () => {
		const argvLog = join(root, 'argv.log');
		const fakeBin = writeFakeFfmpeg(argvLog);
		put('derived/stems/a-instrumental.wav', 1000);

		const transcode = ffmpegTranscoder(fakeBin);
		const ok = await transcode(
			join(root, 'derived/stems/a-instrumental.wav'),
			join(root, 'derived/stems/a-instrumental.flac')
		);
		expect(ok).toBe(true);

		const invocations = readFileSync(argvLog, 'utf8')
			.split('---\n')
			.map((chunk) => chunk.split('\n').filter((l) => l.length > 0))
			.filter((argvv) => argvv.length > 0);
		expect(invocations.length).toBeGreaterThan(0); // the transcoder actually spawned the encoder
		const argv = invocations[0];

		// The destination is a .flac ref, so the codec MUST be flac.
		const ca = argv.indexOf('-c:a');
		expect(ca).toBeGreaterThan(-1);
		expect(argv[ca + 1]).toBe('flac');

		// And it must NOT carry the retired AAC encoder or its bitrate knob into a.flac container.
		expect(argv).not.toContain('aac');
		expect(argv).not.toContain('192k');
		// `-movflags +faststart` is an MP4/MOV concern that is dead once the output is FLAC.
		expect(argv).not.toContain('-movflags');

		// The planned destination really is.flac, so the codec/container agree.
		const out = argv[argv.length - 1];
		expect(out.endsWith('.flac')).toBe(true);
	});

	it('reports failure and leaves the source WAV when the encoder genuinely fails', async () => {
		// A fake ffmpeg exiting non-zero (a real encode error, not a missing binary) must degrade to keeping the
		// larger-but-playable original, and confirms the single-invocation path still reports.
		transcodeDiagnostics.lastError = '';
		const failBin = join(root, 'fail-ffmpeg.sh');
		writeFileSync(failBin, '#!/usr/bin/env bash\necho "boom" >&2\nexit 1\n');
		_chmodSync(failBin, 0o755);
		put('derived/stems/a-instrumental.wav', 1000);

		const transcode = ffmpegTranscoder(failBin);
		const ok = await transcode(
			join(root, 'derived/stems/a-instrumental.wav'),
			join(root, 'derived/stems/a-instrumental.flac')
		);
		expect(ok).toBe(false);
		expect(existsSync(join(root, 'derived/stems/a-instrumental.wav'))).toBe(true); // still playable
		expect(transcodeDiagnostics.lastError).toContain('boom');
	});
});
