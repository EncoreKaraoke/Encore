// The upgrade path's entry point. Measured on the live library before this existed: 13 processed
// songs, 3 with lyrics — 10 that could never get them, because only a stems COMPLETION enqueues align
// and nobody re-processes a working song.
import { test, expect, spyOn } from 'bun:test';
import type { LyricsCandidate, Media } from '$lib/contract';
import { needsLyricsBackfill, BACKFILL_PRIORITY } from '$lib/server/jobs/backfill';
import { bootPasses } from '$lib/server/boot-passes';

let n = 0;
const media = (over: Partial<Media> = {}): Media => ({
	id: `m${++n}`,
	source: 'youtube',
	sourceRef: `v${n}`,
	title: `song ${n}`,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/i-instrumental.flac',
	...over
});
const cand = (timing: LyricsCandidate['timing'], source: LyricsCandidate['textSource'] = 'asr'): LyricsCandidate => ({
	ref: `derived/lyrics/x-${source}-${timing}.json`,
	textSource: source,
	timing,
	textConfidence: source === 'asr' ? 'low' : 'high',
	createdAt: 1
});

test('a processed song with NO lyrics needs a backfill', () => {
	const m = media();
	expect(needsLyricsBackfill([m])).toEqual([m.id]);
});

test('a song already at WORD timings is skipped — re-aligning could not rank higher', () => {
	expect(needsLyricsBackfill([media({ lyricsCandidates: [cand('word')] })])).toEqual([]);
});

test('a song stuck at LINE timings IS re-aligned (line is the floor, word is the goal)', () => {
	const m = media({ lyricsCandidates: [cand('line', 'lrclib')] });
	expect(needsLyricsBackfill([m])).toEqual([m.id]);
});

test('an UNPROCESSED song is skipped — ASR needs the vocals stem, which does not exist yet', () => {
	expect(needsLyricsBackfill([media({ stemStatus: 'none' })])).toEqual([]);
	expect(needsLyricsBackfill([media({ stemStatus: 'queued' })])).toEqual([]);
});

test('a pre-candidate artifact (bare lyricsRef, schema-1) is left alone', () => {
	// it may well already be word-timed; re-aligning would spend an ML pass to learn that
	expect(needsLyricsBackfill([media({ lyricsRef: 'derived/lyrics/m1.json' })])).toEqual([]);
});

test('candidates with no usable timing do not count as having lyrics', () => {
	const m = media({ lyricsCandidates: [cand('none')] });
	expect(needsLyricsBackfill([m])).toEqual([m.id]);
});

test('the backfill never outranks a live process', () => {
	// job priority mirrors rotationSeq (lower = sooner), so dead last is the largest value
	expect(BACKFILL_PRIORITY).toBe(Number.MAX_SAFE_INTEGER);
});

test('mixed catalog: only the ones that need it, and it is idempotent', () => {
	const needs = media();
	const done = media({ lyricsCandidates: [cand('word')] });
	const raw = media({ stemStatus: 'none' });
	const list = [needs, done, raw];
	expect(needsLyricsBackfill(list)).toEqual([needs.id]);
	expect(needsLyricsBackfill(list)).toEqual([needs.id]); // pure — same answer every boot
});

test('the boot pass neither counts nor marks a song whose align already ran (#4786)', async () => {
	// Line-only lyrics and a `ready` align: dedup hands that job back, so nothing is queued for the song.
	const ran = media({ lyricsStatus: undefined, lyricsCandidates: [cand('line')] });
	const fresh = media({ lyricsStatus: undefined });
	const status = new Map([
		[ran.id, 'ready'],
		[fresh.id, 'queued']
	]);
	const logs: string[] = [];
	const log = spyOn(console, 'log').mockImplementation((line: string) => void logs.push(line));
	let dispatched = 0;
	try {
		const pass = bootPasses({
			mediaById: new Map([ran, fresh].map((m) => [m.id, m])),
			jobs: { enqueue: (id: string) => ({ status: status.get(id) }) } as never,
			dispatch: () => void dispatched++
		} as never).find((t) => t.name === 'lyrics backfill')!;
		await pass.run();
	} finally {
		log.mockRestore();
	}
	expect(ran.lyricsStatus).toBeUndefined();
	expect(fresh.lyricsStatus).toBe('queued');
	expect(logs.filter((l) => l.includes('lyrics backfill'))).toEqual([expect.stringContaining('queued 1 align job(s)')]);
	expect(dispatched).toBe(1);
});
