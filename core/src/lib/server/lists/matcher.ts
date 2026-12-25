// One matcher for every outside list (#6103): an outside track becomes a song the box can make, or a miss. The
// library first (a song already here beats any lookup), then one strict YouTube Music lookup, its result kept 30 days
// in `track_matches`. A miss is never addable. See docs/SERVER.md#outside-lists.
import { createHash } from 'node:crypto';
import { ulid, type Media } from '../../contract';
import type { EncoreApp } from '../app';
import { resultToMedia, type SearchResult } from '../media/resolver';
import { originKey } from '../media/online-search';
import { SAME_SONG_SECONDS, artistOf, songKey, titleOf } from '../media/same-song';
import { sameBilling, takesOf, titleKeys } from './aliases';
import type { TrackMatches } from './track-matches-repository';
import type { ExternalTrack } from './types';

type MatchDeps = Pick<EncoreApp, 'media' | 'mediaById' | 'now' | 'ytmusic'>;

const KEEP_MS = 30 * 86_400_000;
/** At most this many lookups at once, across every list: each is a YouTube Music request. */
const CONCURRENCY = 2;
/** The hits one lookup reads; only the first can match. */
const HITS = 5;

/** The track as the cache knows it: a SHA-256 of its artist, title and length bucket, so two lists' copies of a song
 *  share one and nothing on disk is a copy of a provider's list (Deezer's terms allow no local copy). */
export const trackKey = (t: ExternalTrack): string =>
	createHash('sha256')
		.update(
			[songKey(t.artist), songKey(t.title), t.durationSec ? Math.round(t.durationSec / SAME_SONG_SECONDS) : ''].join(
				'\u0000'
			)
		)
		.digest('hex');

/** The same credit; one that goes on after a space ("Lionel Hampton Orchestra", "Harris Jayaraj - Topic"); or the same
 *  billing (`aliases.ts`). Never a piece of a band's own name ("AC" in "AC/DC", "Fire" in "Earth, Wind & Fire").
 *  shortcut: a band whose first word is another artist's whole name ("Earth" and "Earth, Wind & Fire") still
 *  matches through the billing; the title and length must match too. */
function sameArtist(a: string, b: string): boolean {
	const [x, y] = [songKey(a), songKey(b)];
	// Accents folded as songKey folds them, punctuation kept, so "AC/DC" still never starts with "AC ".
	const [p, q] = [a, b].map((s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim());
	return !!x && !!y && (x === y || p!.startsWith(`${q} `) || q!.startsWith(`${p} `) || sameBilling(a, b));
}

/** One spelling of the title in common (`titleKeys`), never a near one, naming the same takes (`takesOf`). */
function sameTitle(a: string, b: string): boolean {
	const theirs = titleKeys(b);
	return takesOf(a) === takesOf(b) && [...titleKeys(a)].some((k) => theirs.has(k));
}

/** Same title, same artist, and lengths within SAME_SONG_SECONDS when both are known. */
function same(title: string, artist: string | null | undefined, sec: number | undefined, t: ExternalTrack): boolean {
	if (!sameTitle(title, t.title)) return false;
	if (!artist || !sameArtist(artist, t.artist)) return false;
	return !sec || !t.durationSec || Math.abs(sec - t.durationSec) <= SAME_SONG_SECONDS;
}

/** A song already in `library` that is this track: its MBID, or its parsed title, artist and length. */
export function libraryMatch(library: readonly Media[], t: ExternalTrack): Media | undefined {
	if (t.mbid) {
		const byMbid = library.find((m) => m.mbid === t.mbid);
		if (byMbid) return byMbid;
	}
	return library.find(
		(m) =>
			same(titleOf(m), artistOf(m), m.durationSec, t) ||
			// A library file's own tags or a confident parse can be missing; the uploader then stands in.
			(!m.artistCanonical && same(titleOf(m), m.artist, m.durationSec, t))
	);
}

/** Whether YouTube Music's top hit is this track. Its song search never comes back empty, so this is the guard. */
export const hitMatches = (hit: SearchResult, t: ExternalTrack): boolean =>
	same(hit.title, hit.artist, hit.durationSec, t);

export type MatchState = { state: 'matched'; media: Media } | { state: 'miss' } | { state: 'pending' };

/** Lookups waiting and running, and the cache table. One per app (`service.ts`). */
export class Matcher {
	#deps: MatchDeps;
	#queue: ExternalTrack[] = [];
	#queued = new Set<string>();
	#running = 0;
	/** Settles when the queue is empty: tests and a caller that must wait. */
	#idle: Promise<void> = Promise.resolve();
	#done: () => void = () => {};

	#matches: TrackMatches;

	constructor(deps: MatchDeps, matches: TrackMatches) {
		this.#deps = deps;
		this.#matches = matches;
	}

	/** The song a cached lookup found, made a `media` row if the library no longer has one. */
	#fromCache(t: ExternalTrack): MatchState | null {
		const row = this.#matches.get(trackKey(t));
		if (!row || this.#deps.now() - row.matchedAt >= KEEP_MS) return null;
		if (row.state === 'miss') return { state: 'miss' };
		const key = originKey(row.source ?? 'youtube', row.sourceRef ?? '');
		const media = [...this.#deps.mediaById.values()].find((m) => originKey(m.source, m.sourceRef) === key);
		// The song left the library since: look it up again, so its row comes back with fresh names.
		return media ? { state: 'matched', media } : null;
	}

	/** What a track is now. A track with no answer yet is queued for one lookup and is `pending`. */
	stateOf(library: readonly Media[], t: ExternalTrack): MatchState {
		const here = libraryMatch(library, t);
		if (here) return { state: 'matched', media: here };
		const cached = this.#fromCache(t);
		if (cached) return cached;
		const key = trackKey(t);
		if (!this.#queued.has(key)) {
			this.#queued.add(key);
			this.#queue.push(t);
			this.#pump();
		}
		return { state: 'pending' };
	}

	/** Resolves once nothing is queued or running. */
	idle(): Promise<void> {
		return this.#idle;
	}

	#pump(): void {
		if (this.#running === 0 && this.#queue.length) this.#idle = new Promise((resolve) => (this.#done = resolve));
		while (this.#running < CONCURRENCY && this.#queue.length) {
			const t = this.#queue.shift()!;
			this.#running++;
			void this.#lookup(t).finally(() => {
				this.#running--;
				this.#queued.delete(trackKey(t));
				if (this.#queue.length) this.#pump();
				else if (this.#running === 0) this.#done();
			});
		}
	}

	async #lookup(t: ExternalTrack): Promise<void> {
		let hits: SearchResult[];
		try {
			hits = await this.#deps.ytmusic.search(`${t.artist} ${t.title}`, HITS);
		} catch {
			// No answer is not a miss: nothing is stored, and the next read asks again.
			return;
		}
		const top = hits[0];
		const now = this.#deps.now();
		const row =
			top && top.source === 'youtube' && hitMatches(top, t)
				? {
						trackKey: trackKey(t),
						state: 'matched' as const,
						source: 'youtube' as const,
						sourceRef: top.sourceRef,
						matchedAt: now
					}
				: { trackKey: trackKey(t), state: 'miss' as const, source: null, sourceRef: null, matchedAt: now };
		if (row.state === 'matched') this.#materialise(top!);
		this.#matches.put(row, now - KEEP_MS);
	}

	/** The hit as a `media` row, as `part=online` search makes one: the one already there by origin, else a new one. */
	#materialise(hit: SearchResult): void {
		const key = originKey(hit.source, hit.sourceRef);
		if ([...this.#deps.mediaById.values()].some((m) => originKey(m.source, m.sourceRef) === key)) return;
		const m = resultToMedia(ulid(), hit);
		this.#deps.mediaById.set(m.id, m);
		this.#deps.media.upsert(m);
	}
}
