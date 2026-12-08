// guard: the browse block answered "is this song ready" three different ways, so browsing could reveal a
// song the library hides and a chip's count could open an empty list. The gap is one row shape, a song
// mid-align, which `listReady` and `byTag` hid while `byArtist`, `artistFacets` and `tagFacets` counted it.
// Every reader is asked about every row shape below, with ids hard-coded from the seed.
import { beforeEach, describe, expect, it } from 'bun:test';
import { MediaRepository } from '$lib/server/media/repository';
import { migratedDb } from '$lib/server/db/test-db';
import { instrumentalKey, lyricsKey } from '$lib/server/media/paths';
import type { Media } from '$lib/contract';
import { EMPTY_SONG_PROFILE } from '$lib/contract';

/** A finished song: both gates satisfied. */
const finished = (id: string): Media => ({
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

/** MID-ALIGN, the defect window: separation done, alignment still enqueued, no lyrics artifact. */
const midAlign = (id: string): Media => ({
	...finished(id),
	lyricsStatus: 'queued',
	lyricsRef: undefined
});

// The stems gate is `stemStatus === 'ready' && !!instrumentalRef` and the lyrics gate
// `lyricsStatus === 'ready' || !!lyricsRef`, so there are four not-ready shapes `midAlign` does not
// express plus one ready shape it hides. One seeded row each.

/** Nothing acquired: separation never started, so there is no instrumental either. */
const unacquired = (id: string): Media => ({
	...finished(id),
	stemStatus: 'none',
	instrumentalRef: undefined
});

/** Separation enqueued and not finished — the status arm of the stems gate, mid-flight. */
const stemsQueued = (id: string): Media => ({
	...finished(id),
	stemStatus: 'queued',
	instrumentalRef: undefined
});

/** The ARTIFACT arm alone: satisfies the status column a SQL narrowing reads and is still not singable. */
const stemsReadyNoArtifact = (id: string): Media => ({
	...finished(id),
	instrumentalRef: undefined
});

/** Alignment never ran: `lyricsStatus: 'none'` and no artifact. */
const lyricsNeverRan = (id: string): Media => ({
	...finished(id),
	lyricsStatus: 'none',
	lyricsRef: undefined
});

/**
 * A LEGACY row: no `lyricsStatus`, but a lyrics artifact. `gates.ts` treats that as done deliberately —
 * narrowing the gate to `lyricsStatus === 'ready'` makes every pre-upgrade song unsingable forever. It is
 * the only row besides `finished` that any reader may return.
 */
const legacyLyricsRef = (id: string): Media => ({
	...finished(id),
	lyricsStatus: 'none',
	lyricsRef: lyricsKey(id)
});

let repo: MediaRepository;

describe('every browse reader answers readiness the same way', () => {
	beforeEach(() => {
		repo = new MediaRepository(migratedDb());
		// Ready rows are 'a' (finished) and 'h' (legacy lyricsRef). Five not-ready rows share artist 'The Band'
		// with a, so a leak INFLATES that facet count and lengthens its filter; each not-ready row also holds
		// its tag ALONE, so the tag readers name WHICH row leaked rather than only reporting a wrong total.
		repo.upsert(finished('a'));
		repo.upsert(midAlign('b'));
		repo.upsert(midAlign('c'));
		repo.upsert(unacquired('d'));
		repo.upsert(stemsQueued('e'));
		repo.upsert(stemsReadyNoArtifact('f'));
		repo.upsert(lyricsNeverRan('g'));
		repo.upsert(legacyLyricsRef('h'));
		repo.setCanonical('a', { artist: 'The Band' });
		repo.setCanonical('b', { artist: 'The Band' });
		repo.setCanonical('c', { artist: 'Other' });
		repo.setCanonical('d', { artist: 'The Band' });
		repo.setCanonical('e', { artist: 'The Band' });
		repo.setCanonical('f', { artist: 'The Band' });
		repo.setCanonical('g', { artist: 'The Band' });
		repo.setCanonical('h', { artist: 'Legacy Library' });
		repo.setTags('a', 'tag', ['acoustic']);
		repo.setTags('b', 'tag', ['acoustic']);
		repo.setTags('c', 'tag', ['ballad']);
		repo.setTags('d', 'tag', ['unacquired']);
		repo.setTags('e', 'tag', ['stems-queued']);
		repo.setTags('f', 'tag', ['no-instrumental']);
		repo.setTags('g', 'tag', ['lyrics-never-ran']);
		repo.setTags('h', 'tag', ['legacy']);
	});

	// Expected values are hard-coded from the seed, never derived by re-running `readyToSing`. `readySongs`
	// orders newest-id-first, so the library reads ['h', 'a'].
	it('the library list holds only the ready songs', () => {
		expect(repo.listReady().map((m) => m.id)).toEqual(['h', 'a']);
	});

	it('the artist filter does not reveal the not-ready songs the library hides (F1)', () => {
		// Before the fix this returned six ids: filtering narrowed INTO rows the unnarrowed list refuses.
		expect(repo.byArtist('The Band').map((m) => m.id)).toEqual(['a']);
		// 'Other' has one song and it is not ready, so its filter is empty…
		expect(repo.byArtist('Other')).toEqual([]);
		expect(repo.byArtist('Legacy Library').map((m) => m.id)).toEqual(['h']);
	});

	it('the artist rail counts only ready songs, and never offers a heading that opens empty (F2)', () => {
		// Before the fix: 6 under a chip whose list holds 1, and an 'Other' chip opening empty. Facet order is
		// count desc, then value asc.
		expect(repo.artistFacets()).toEqual([
			{ artist: 'Legacy Library', count: 1 },
			{ artist: 'The Band', count: 1 }
		]);
	});

	it('the tag rail counts only ready songs, and never offers a heading that opens empty (F2)', () => {
		// Before the fix five of these seven chips opened an empty list.
		expect(repo.tagFacets()).toEqual([
			{ tag: 'acoustic', count: 1 },
			{ tag: 'legacy', count: 1 }
		]);
	});

	it('the tag filter holds only the ready songs', () => {
		expect(repo.byTag('acoustic').map((m) => m.id)).toEqual(['a']);
		expect(repo.byTag('ballad')).toEqual([]);
		expect(repo.byTag('legacy').map((m) => m.id)).toEqual(['h']);
	});

	// One row per not-ready gate shape against all five readers; `it.each` names the shape in the failure
	// line, so a leak points at the gate arm that let it through. Each row holds its tag alone except b,
	// which shares 'acoustic' with a.
	it.each([
		['b', 'mid-align, sharing both groupings with a', 'The Band', 'acoustic'],
		['c', 'mid-align, sole holder of its groupings', 'Other', 'ballad'],
		['d', 'unacquired — separation never started', 'The Band', 'unacquired'],
		['e', 'separation still enqueued', 'The Band', 'stems-queued'],
		['f', "stemStatus 'ready' with no instrumental artifact", 'The Band', 'no-instrumental'],
		['g', 'alignment never ran', 'The Band', 'lyrics-never-ran']
	])('%s (%s) is hidden by every one of the five readers', (id, _shape, artist, tag) => {
		expect(repo.listReady().map((m) => m.id)).not.toContain(id);
		expect(repo.byArtist(artist).map((m) => m.id)).not.toContain(id);
		expect(repo.byTag(tag).map((m) => m.id)).not.toContain(id);
		// A leak shows as an extra heading or an inflated count; both totals are hard-coded from the seed.
		expect(repo.artistFacets()).toEqual([
			{ artist: 'Legacy Library', count: 1 },
			{ artist: 'The Band', count: 1 }
		]);
		expect(repo.tagFacets()).toEqual([
			{ tag: 'acoustic', count: 1 },
			{ tag: 'legacy', count: 1 }
		]);
	});

	it('the legacy lyrics-artifact row IS ready, and every one of the five readers shows it', () => {
		// The other direction: dropping the legacy arm in `gates.ts` HIDES this song from all five readers, and
		// 'a' alone cannot detect that because it satisfies either spelling.
		expect(repo.listReady().map((m) => m.id)).toContain('h');
		expect(repo.byArtist('Legacy Library').map((m) => m.id)).toEqual(['h']);
		expect(repo.byTag('legacy').map((m) => m.id)).toEqual(['h']);
		expect(repo.artistFacets()).toContainEqual({ artist: 'Legacy Library', count: 1 });
		expect(repo.tagFacets()).toContainEqual({ tag: 'legacy', count: 1 });
	});

	// The invariants, stated over whatever the readers return rather than over the seed.
	it('every artist facet count equals the length of the filter it opens, whose rows are all in the library', () => {
		const libraryIds = new Set(repo.listReady().map((m) => m.id));
		const facets = repo.artistFacets();
		expect(facets.length).toBeGreaterThan(0); // not vacuous: there IS a facet to check
		for (const f of facets) {
			const opened = repo.byArtist(f.artist);
			expect(opened.length).toBe(f.count);
			expect(opened.length).toBeGreaterThan(0); // a chip never lands on an empty list
			for (const m of opened) expect(libraryIds.has(m.id)).toBe(true);
		}
	});

	it('every tag facet count equals the length of the filter it opens, whose rows are all in the library', () => {
		const libraryIds = new Set(repo.listReady().map((m) => m.id));
		const facets = repo.tagFacets();
		expect(facets.length).toBeGreaterThan(0);
		for (const f of facets) {
			const opened = repo.byTag(f.tag);
			expect(opened.length).toBe(f.count);
			expect(opened.length).toBeGreaterThan(0);
			for (const m of opened) expect(libraryIds.has(m.id)).toBe(true);
		}
	});
});

// Sentinel: with every not-ready row absent the invariants must still hold, or they are unsatisfiable
// and the redness above says nothing about the not-ready windows.
describe('the same invariants hold for a library of finished songs alone', () => {
	it('a finished-only library agrees across all five readers', () => {
		const r = new MediaRepository(migratedDb());
		r.upsert(finished('a'));
		r.setCanonical('a', { artist: 'The Band' });
		r.setTags('a', 'tag', ['acoustic']);

		expect(r.listReady().map((m) => m.id)).toEqual(['a']);
		expect(r.byArtist('The Band').map((m) => m.id)).toEqual(['a']);
		expect(r.artistFacets()).toEqual([{ artist: 'The Band', count: 1 }]);
		expect(r.byTag('acoustic').map((m) => m.id)).toEqual(['a']);
		expect(r.tagFacets()).toEqual([{ tag: 'acoustic', count: 1 }]);
	});
});
