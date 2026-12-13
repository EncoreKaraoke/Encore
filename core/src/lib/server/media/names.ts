// A song's canonical artist and title, and how each was obtained, decided on every write of its row. See
// docs/SERVER.md#media-storage-and-paths.

import type { Media } from '../../contract';
import { parseTrackTitle, type TrackParseRule } from './track-title';

/** How a derived field was obtained. */
export interface FieldProvenance {
	/** `file`: a library file's own tags or `Artist - Title` name (#1423). */
	by: TrackParseRule | 'manual' | 'musicbrainz' | 'lrclib' | 'youtube' | 'file';
	confidence: 'high' | 'medium' | 'low';
}

export type Provenance = Partial<Record<'artist' | 'title' | 'album' | 'year' | 'genre', FieldProvenance>>;

export interface Names {
	provenance: Provenance;
	/** Null on a guess: a heading or a lyrics lookup is never a lie. */
	artistCanonical: string | null;
	titleCanonical: string | null;
}

const FILE_NAMED: FieldProvenance = { by: 'file', confidence: 'medium' };
const MANUAL: FieldProvenance = { by: 'manual', confidence: 'high' };
// Evidence a re-parse never beats.
const CITED = ['manual', 'musicbrainz', 'youtube'];

const trusted = (value: string | null, p: FieldProvenance | undefined) => (!p || p.confidence === 'low' ? null : value);

/** PURE. `prev` is the row's names before this write, so a citation or the host's rename survives a re-parse. */
export function namesOf(m: Media, prev?: Names): Names {
	const was = prev?.provenance ?? {};
	// The host's rename beats everything, and a later worker annotation never undoes it (applyAnnotation refuses).
	if (m.annotation?.source === 'manual') {
		return {
			provenance: { ...was, artist: MANUAL, title: MANUAL },
			artistCanonical: m.artistCanonical ?? null,
			titleCanonical: m.titleCanonical ?? m.title
		};
	}
	const parsed = parseTrackTitle(m.title, m.artist ?? null);
	const keep = (field: 'artist' | 'title') => CITED.includes(was[field]?.by ?? '');
	const named = was.artist?.by === 'manual';
	const cited =
		!named && (m.annotation?.source === 'musicbrainz' || m.annotation?.source === 'youtube') ? m.annotation : undefined;
	const citedBy = cited?.source === 'youtube' ? ('youtube' as const) : ('musicbrainz' as const);
	// A library file's own name (#1423) is not an uploader's, so the re-parse must not demote it to `low`.
	const fromFile = !named && !cited && m.annotation?.source === 'file';
	const guessed: FieldProvenance = fromFile ? FILE_NAMED : { by: parsed.by, confidence: parsed.confidence };
	const fileOr = (field: 'artist' | 'title', parsedValue: string | null) =>
		fromFile && !keep(field)
			? ((field === 'artist' ? m.artistCanonical : m.titleCanonical) ?? parsedValue)
			: parsedValue;

	const provenance: Provenance = cited
		? {
				...was,
				artist: { by: citedBy, confidence: cited.confidence },
				title: { by: citedBy, confidence: cited.confidence }
			}
		: { ...was, ...(keep('artist') ? {} : { artist: guessed }), ...(keep('title') ? {} : { title: guessed }) };
	const artist = cited
		? (m.artistCanonical ?? parsed.artist)
		: keep('artist')
			? (prev?.artistCanonical ?? null)
			: fileOr('artist', parsed.artist);
	const title = cited
		? (m.titleCanonical ?? parsed.title)
		: keep('title')
			? (prev?.titleCanonical ?? null)
			: (fileOr('title', parsed.title) ?? parsed.title);
	return {
		provenance,
		artistCanonical: trusted(artist, provenance.artist),
		titleCanonical: trusted(title, provenance.title)
	};
}
