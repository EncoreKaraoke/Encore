// One matcher for every outside list (#6103): an outside track becomes a song the box can make, or a miss. The
// library first (a song already here beats any lookup), then the lists service's one strict YouTube Music lookup,
// queued and kept 30 days there (`lists/src/lookups.ts`, #6104). A matched hit becomes a `media` row here, as
// `part=online` search makes one. A miss is never addable. See docs/SERVER.md#outside-lists.
import { ulid, type Media } from '../../contract';
import type { EncoreApp } from '../app';
import { resultToMedia } from '../media/resolver';
import { originKey } from '../media/online-search';
import { artistOf, titleOf } from '../media/same-song';
import { same } from '../../../../../lists/src/match';
import { MATCH_MAX } from '../../../../../lists/src/http';
import type { MatchAnswer } from '../../../../../lists/src/lookups';
import type { ExternalTrack } from '../../../../../lists/src/types';
import type { MusicHit } from '../../../../../lists/src/ytmusic';

type MatchDeps = Pick<EncoreApp, 'media' | 'mediaById'>;

/** The lists service's answers for these tracks, in order; null when it gave none. */
export type AskMatches = (tracks: ExternalTrack[]) => Promise<MatchAnswer[] | null>;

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

export type MatchState = { state: 'matched'; media: Media } | { state: 'miss' } | { state: 'pending' };

/** Each track's state: the library's song, else the service's answer, asked MATCH_MAX tracks at a time. A part it
 *  gave no answer for is `pending`, so the list asks again. */
export async function matchAll(
	deps: MatchDeps,
	library: readonly Media[],
	tracks: readonly ExternalTrack[],
	ask: AskMatches
): Promise<MatchState[]> {
	const out: (MatchState | undefined)[] = tracks.map((t) => {
		const here = libraryMatch(library, t);
		return here ? { state: 'matched', media: here } : undefined;
	});
	const rest = out.flatMap((s, i) => (s ? [] : [i]));
	for (let from = 0; from < rest.length; from += MATCH_MAX) {
		const part = rest.slice(from, from + MATCH_MAX);
		const answers = await ask(part.map((i) => tracks[i]!));
		part.forEach((i, n) => {
			const a = answers?.length === part.length ? answers[n] : undefined;
			out[i] =
				a?.state === 'matched'
					? { state: 'matched', media: mediaFor(deps, a.hit) }
					: a?.state === 'miss'
						? { state: 'miss' }
						: { state: 'pending' };
		});
	}
	return out as MatchState[];
}

/** The hit as a `media` row: the one already there by origin, else a new one. */
function mediaFor(deps: MatchDeps, hit: MusicHit): Media {
	const key = originKey(hit.source, hit.sourceRef);
	const there = [...deps.mediaById.values()].find((m) => originKey(m.source, m.sourceRef) === key);
	if (there) return there;
	const m = resultToMedia(ulid(), hit);
	deps.mediaById.set(m.id, m);
	deps.media.upsert(m);
	return m;
}
