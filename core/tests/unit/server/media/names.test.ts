// A song's canonical names and their provenance, decided on every write of its row. The rule that matters: a guess
// never becomes a heading, and a re-parse never undoes a citation or the host's rename.
import { describe, expect, it } from 'bun:test';
import type { Media } from '$lib/contract';
import { namesOf } from '$lib/server/media/names';

// A real-shaped row: the uploader in `artist`, the real artist buried in `title`.
const media = (over: Partial<Media> = {}): Media => ({
	id: 'm1',
	source: 'youtube',
	sourceRef: 'djV11Xbc914',
	title: 'Britney Spears - Baby One More Time (Lyrics)',
	artist: '7clouds',
	durationSec: 210,
	stemStatus: 'none',
	...over
});

describe('a parsed title', () => {
	it('names the artist and title with the normalizer, not the uploader', () => {
		expect(namesOf(media())).toEqual({
			provenance: {
				artist: { by: 'title-split', confidence: 'medium' },
				title: { by: 'title-split', confidence: 'medium' }
			},
			artistCanonical: 'Britney Spears',
			titleCanonical: 'Baby One More Time'
		});
	});

	it('a confident parse names the artist', () => {
		const n = namesOf(media({ title: 'Daft Punk - One More Time (Official Video)', artist: 'Daft Punk' }));
		expect(n.provenance.artist?.confidence).toBe('high');
		expect(n.artistCanonical).toBe('Daft Punk');
	});

	it('a low-confidence guess is stored as null, so it never becomes a heading or a lookup', () => {
		const n = namesOf(media({ title: 'Baby One More Time', artist: '7clouds' }));
		expect(n.provenance.artist?.confidence).toBe('low');
		expect(n.artistCanonical).toBeNull();
		expect(n.titleCanonical).toBeNull();
	});
});

describe('a citation', () => {
	const cited = (source: 'musicbrainz' | 'youtube') =>
		media({
			title: 'some noisy upload title',
			artist: 'SomeChannel',
			artistCanonical: 'a-ha',
			titleCanonical: 'Take On Me',
			annotation: { source, confidence: 'high' }
		});

	it.each(['musicbrainz', 'youtube'] as const)('from %s names the song and is recorded as such', (source) => {
		expect(namesOf(cited(source))).toEqual({
			provenance: { artist: { by: source, confidence: 'high' }, title: { by: source, confidence: 'high' } },
			artistCanonical: 'a-ha',
			titleCanonical: 'Take On Me'
		});
	});

	it.each(['musicbrainz', 'youtube'] as const)(
		'from %s is not re-parsed away by a write that lost the annotation',
		(source) => {
			const prev = namesOf(cited(source));
			const again = namesOf(media({ title: 'some noisy upload title', artist: 'SomeChannel' }), prev);
			expect(again).toEqual(prev);
		}
	);
});

describe("a library file's own name (#1423)", () => {
	const local = media({
		source: 'local',
		sourceRef: 'library/TheFatRat - Chosen.flac',
		title: 'Chosen',
		artist: 'TheFatRat',
		artistCanonical: 'TheFatRat',
		titleCanonical: 'Chosen',
		annotation: { source: 'file', confidence: 'medium' }
	});

	it('is a medium `file` provenance, kept as the canonicals', () => {
		const n = namesOf(local);
		expect(n.provenance.artist).toEqual({ by: 'file', confidence: 'medium' });
		expect(n).toMatchObject({ artistCanonical: 'TheFatRat', titleCanonical: 'Chosen' });
	});

	it('the same strings with no `file` annotation are an uploader guess, and name nothing', () => {
		expect(namesOf({ ...local, annotation: undefined }).artistCanonical).toBeNull();
	});
});

describe("the host's rename", () => {
	const renamed = media({
		title: 'Baby One More Time',
		artistCanonical: 'Britney Spears',
		titleCanonical: 'Baby One More Time',
		annotation: { source: 'manual', confidence: 'high' }
	});

	it('is manual and high, and keeps the album, year and genre provenance it had', () => {
		const prev = { ...namesOf(media()), provenance: { year: { by: 'musicbrainz', confidence: 'high' } as const } };
		const n = namesOf(renamed, prev);
		expect(n.provenance).toEqual({
			artist: { by: 'manual', confidence: 'high' },
			title: { by: 'manual', confidence: 'high' },
			year: { by: 'musicbrainz', confidence: 'high' }
		});
		expect(n).toMatchObject({ artistCanonical: 'Britney Spears', titleCanonical: 'Baby One More Time' });
	});

	it('beats a later citation, a file name and a re-parse', () => {
		const prev = namesOf(renamed);
		for (const later of [
			media({ title: 'Some Totally Different Title - X' }),
			media({ artistCanonical: 'Someone', annotation: { source: 'musicbrainz', confidence: 'high' } }),
			media({ artistCanonical: 'Someone', annotation: { source: 'file', confidence: 'medium' } })
		]) {
			const n = namesOf(later, prev);
			expect(n.provenance.artist?.by).toBe('manual');
			expect(n.artistCanonical).toBe('Britney Spears');
		}
	});

	it('an artist cleared by the host is null, and the title falls back to the one shown', () => {
		const n = namesOf({ ...renamed, artistCanonical: undefined, titleCanonical: undefined });
		expect(n).toMatchObject({ artistCanonical: null, titleCanonical: 'Baby One More Time' });
	});
});
