// An align job reports EVERY artifact it produced; the core stores the set and re-picks the
// chosen one. The property that matters is that storage can never regress — a coarser source arriving
// later must not displace existing word timings, which a "last write wins" ref would have done.
import { test, expect } from 'bun:test';
import type { LyricsCandidate, Media } from '$lib/contract';
import { chosenCandidate } from '$lib/contract';
import { setMediaLyrics } from '$lib/server/jobs/process';

// toRelativeKey strips the REAL MEDIA_DIR, so the absolute paths a worker reports only relativize
// against the configured root (see paths.ts). Pin it, as the other media tests do.
process.env.MEDIA_DIR = '/srv/encore/media';
import { mediaFromV7 } from '$lib/server/media/sidecar';
import { afterWipe, v7File } from './db-wipe';

const media = (over: Partial<Media> = {}): Media => ({
	id: 'm1',
	source: 'youtube',
	sourceRef: 'vid',
	title: 'Toto - Africa (Lyrics)',
	artist: 'Vibe Music',
	durationSec: 295,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/i-instrumental.flac',
	...over
});

const cand = (source: string, timing: string, over: Partial<LyricsCandidate> = {}): LyricsCandidate => ({
	ref: `derived/lyrics/m1-${source}.json`,
	textSource: source as LyricsCandidate['textSource'],
	timing: timing as LyricsCandidate['timing'],
	textConfidence: source === 'asr' ? 'low' : 'high',
	createdAt: 1,
	...over
});

function withMedia(m: Media) {
	return new Map<string, Media>([[m.id, m]]);
}

test('candidates are stored and lyricsRef points at the best one', () => {
	const m = media();
	const by = withMedia(m);
	expect(setMediaLyrics('m1', undefined, by, [cand('asr', 'word'), cand('lrclib', 'word')])).toBe(true);
	expect(m.lyricsCandidates).toHaveLength(2);
	expect(m.lyricsRef).toBe('derived/lyrics/m1-lrclib.json'); // authoritative wins
});

test('THE REGRESSION GUARD: a later line-level source does not displace existing word timings', () => {
	const m = media();
	const by = withMedia(m);
	setMediaLyrics('m1', undefined, by, [cand('lrclib', 'word')]);
	const wordRef = m.lyricsRef;
	// a second align run later yields only a coarse caption tier
	setMediaLyrics('m1', undefined, by, [cand('captions', 'line', { createdAt: 999 })]);
	expect(m.lyricsRef).toBe(wordRef); // unchanged
	expect(m.lyricsCandidates).toHaveLength(2); // but the new one is retained for later
});

test('worker-reported ABSOLUTE paths are normalized to media-relative refs', () => {
	const m = media();
	const by = withMedia(m);
	setMediaLyrics('m1', undefined, by, [cand('asr', 'word', { ref: '/srv/encore/media/derived/lyrics/m1-asr.json' })]);
	expect(m.lyricsRef).toBe('derived/lyrics/m1-asr.json'); // safeMediaPath rejects a leading slash
});

test('a set with nothing showable does not clear a working lyricsRef', () => {
	const m = media({ lyricsRef: 'derived/lyrics/m1-good.json' });
	const by = withMedia(m);
	setMediaLyrics('m1', undefined, by, [cand('lrclib', 'none')]);
	expect(m.lyricsRef).toBe('derived/lyrics/m1-good.json');
});

test('an older worker sending only `uri` still works (legacy uri-only path)', () => {
	const m = media();
	const by = withMedia(m);
	expect(setMediaLyrics('m1', '/srv/encore/media/derived/lyrics/m1.json', by)).toBe(true);
	expect(m.lyricsRef).toBe('derived/lyrics/m1.json');
	expect(m.lyricsCandidates).toBeUndefined();
});

// ── through a DB wipe ─────────────────────────────────────────────────────────
test('candidates survive a DB wipe through the meta/ export', () => {
	const m = media();
	setMediaLyrics('m1', undefined, withMedia(m), [cand('asr', 'word'), cand('lrclib', 'word')]);
	const back = afterWipe(m)!;
	expect(back.lyricsCandidates).toHaveLength(2);
	expect(back.lyricsRef).toBe('derived/lyrics/m1-lrclib.json');
	expect(chosenCandidate(back)?.textSource).toBe('lrclib'); // provenance is derivable for the TV
});

test('a schema-7 import re-picks a stored pointer that disagrees with the ranking', () => {
	// as if an older worker chose badly
	const s = v7File(
		media({ lyricsRef: 'derived/lyrics/m1-asr.json', lyricsCandidates: [cand('asr', 'word'), cand('lrclib', 'word')] })
	);
	expect(mediaFromV7(s).lyricsRef).toBe('derived/lyrics/m1-lrclib.json');
});

test('a SCHEMA-1 record (no candidates) still resolves, with provenance unknown', () => {
	const back = mediaFromV7(v7File(media({ lyricsRef: 'derived/lyrics/m1.json' })));
	expect(back.lyricsRef).toBe('derived/lyrics/m1.json');
	expect(chosenCandidate(back)).toBeNull(); // honest: we do not know where that text came from
});

// ──: a human override outranks the ranker, everywhere the chosen candidate is resolved ──

test('setMediaLyrics HONORS a human override over pickBestLyrics on a later align completion', () => {
	// The song already has a pinned override on the ASR candidate; a re-time completes reporting both.
	// Without the pin, pickBestLyrics would move lyricsRef to lrclib (rank 5). The pin must hold.
	const m = media({ lyricsOverrideRef: 'derived/lyrics/m1-asr.json' });
	const by = withMedia(m);
	expect(setMediaLyrics('m1', undefined, by, [cand('asr', 'word'), cand('lrclib', 'word')])).toBe(true);
	expect(m.lyricsRef).toBe('derived/lyrics/m1-asr.json'); // the pin wins — reds if setMediaLyrics reverts to pickBestLyrics
});

test('a schema-7 import HONORS a human override', () => {
	const s = v7File(
		media({
			lyricsCandidates: [cand('asr', 'word'), cand('lrclib', 'word')],
			lyricsOverrideRef: 'derived/lyrics/m1-asr.json'
		})
	);
	// Ranking alone would pick lrclib; the override wins on import.
	expect(mediaFromV7(s).lyricsRef).toBe('derived/lyrics/m1-asr.json');
});

test('a STALE override (ref no longer stored) falls back to the ranking, never blanks the overlay', () => {
	const s = v7File(
		media({ lyricsCandidates: [cand('lrclib', 'word')], lyricsOverrideRef: 'derived/lyrics/m1-gone.json' })
	);
	expect(mediaFromV7(s).lyricsRef).toBe('derived/lyrics/m1-lrclib.json');
});

test('the override survives a DB wipe and back onto runtime Media', () => {
	const m = media({
		lyricsOverrideRef: 'derived/lyrics/m1-asr.json',
		lyricsRef: 'derived/lyrics/m1-asr.json',
		lyricsCandidates: [cand('asr', 'word'), cand('lrclib', 'word')]
	});
	const back = afterWipe(m)!;
	expect(back.lyricsOverrideRef).toBe('derived/lyrics/m1-asr.json');
	expect(back.lyricsRef).toBe('derived/lyrics/m1-asr.json');
});
