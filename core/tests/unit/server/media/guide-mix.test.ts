// The guide mix through the CORE: the pure path decision, and the two round trips that decide whether a mix
// survives a restart (the row, and the meta/ export a DB wipe imports). `guidePath` exists as a pure function so
// that "a song with a mix NEVER also mounts a second element" is testable at all.
import { test, expect, describe } from 'bun:test';
import { guidePath, hasGuidingTrack, type Media } from '$lib/contract';
import { guideMixKey, GUIDE_MIX_EXT } from '$lib/server/media/paths';
import { derivedRefsOf } from '$lib/server/media/retention';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { media } from '$lib/server/db/schema';
import { MediaRepository } from '$lib/server/media/repository';
import { setMediaGuideMix } from '$lib/server/jobs/process';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { leasedHub } from '../jobs/leased-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { exportFromFile } from '$lib/server/media/sidecar';
import { afterWipe } from './db-wipe';

const ready = (over: Partial<Media> = {}): Media =>
	({
		id: 'm1',
		source: 'youtube',
		sourceRef: 'abc',
		title: 'A Song',
		durationSec: 200,
		stemStatus: 'ready',
		instrumentalRef: 'derived/stems/m1-instrumental.flac',
		...over
	}) as Media;

describe('guidePath — which guide the TV plays, and never both', () => {
	test('a mix wins over the vocals stem, so a second element is never mounted beside it', () => {
		// Mix AND element sounds the vocals twice: a doubled, flanged vocal — what the mix exists to remove.
		const m = ready({ vocalsRef: 'derived/stems/m1-vocals.flac', guideMixRef: guideMixKey('m1') });
		expect(guidePath(m)).toEqual({ kind: 'mix', ref: 'derived/stems/m1-guidemix.flac' });
	});

	test('no mix means NO guide — a vocals stem is not a second audible path', () => {
		// A `vocalsRef` is the stem the mix is BUILT from, not evidence the song can be guided from one
		// playhead. Returning it re-opens the two-decoder path, whose drift governor could only compare
		// `currentTime` — which excludes each element's output latency — and so converged on "aligned"
		// while the room heard an offset. No tuning reaches that, which is why the fallback is gone.
		const m = ready({ vocalsRef: 'derived/stems/m1-vocals.flac' });
		expect(guidePath(m)).toEqual({ kind: 'none' });
	});

	test('a mix on a song that is NOT playable offers nothing — the guide is an overlay on something', () => {
		// Mirrors hasGuidingTrack rather than re-deriving playability, so the two cannot disagree.
		const m = ready({ stemStatus: 'queued', instrumentalRef: undefined, guideMixRef: guideMixKey('m1') });
		expect(guidePath(m)).toEqual({ kind: 'none' });
		expect(hasGuidingTrack(m)).toBe(false);
	});

	test('neither a mix nor a stem is "none", not an element with an empty ref', () => {
		expect(guidePath(ready())).toEqual({ kind: 'none' });
	});

	test('an empty-string mix ref is not a mix — it would resolve to /media/ and 404', () => {
		const m = ready({ vocalsRef: 'derived/stems/m1-vocals.flac', guideMixRef: '' });
		expect(guidePath(m)).toEqual({ kind: 'none' }); // falsy ref → no mix → no guide at all
	});
});

describe('the key', () => {
	test('sits beside the stems it is built from, and cannot read as a mixdown', () => {
		expect(guideMixKey('abc123')).toBe('derived/stems/abc123-guidemix.flac');
	});

	test('is FLAC, matching the worker GUIDE_MIX_EXT — a mismatch 404s on a file that exists', () => {
		expect(GUIDE_MIX_EXT).toBe('flac');
	});
});

describe('the DB column', () => {
	test('0011 applies, defaults null, and round-trips through BOTH mapping directions', () => {
		// Exercise BOTH directions: a dropped `toRow` field records the mix in memory and loses it on restart.
		const { db } = openDb(':memory:');
		runMigrations(db);
		const repo = new MediaRepository(db);
		repo.upsert(ready({ id: 'x1', guideMixRef: guideMixKey('x1') }));
		repo.upsert(ready({ id: 'x0' }));

		const rows = new Map(
			db
				.select()
				.from(media)
				.all()
				.map((r) => [r.id, r.guideMixRef])
		);
		expect(rows.get('x1')).toBe('derived/stems/x1-guidemix.flac');
		expect(rows.get('x0')).toBeNull(); // no mix — guidePath reads this as the two-element path

		// Back through fromRow, null maps to UNDEFINED — not the string "null" and not an empty ref.
		const byId = new Map(repo.all().map((m) => [m.id, m.guideMixRef]));
		expect(byId.get('x1')).toBe('derived/stems/x1-guidemix.flac');
		expect(byId.get('x0')).toBeUndefined();
	});
});

describe('the worker wire field', () => {
	// The lesson songProfile paid for: the core read `artifacts.stems.songProfile` while the worker published
	// `artifacts.songProfile`, both mocks agreed with themselves, and every separated song stalled forever.
	/** A real hub with m1 holding an old mix, its stems job running on w1. `discarded` records the file deletes. */
	const hubWithRunningStems = () => {
		const db = seedRows(migratedDb(), { media: ['m1'] });
		const attempts = new AttemptLedger(db);
		const jobs = new JobRepository(db, attempts);
		const mediaById = new Map([['m1', ready({ guideMixRef: guideMixKey('m1') })]]);
		const discarded: string[] = [];
		const hub = leasedHub({
			jobs,
			attempts,
			registry: new WorkerRegistry(),
			mediaById,
			toWorker: () => {},
			broadcast: () => {},
			onMediaReady: () => {},
			now: () => 1_700_000_000_000,
			queueEntries: () => [],
			discardGuideMix: (id) => void discarded.push(id)
		});
		const job = jobs.enqueue('m1', 'stems', 0, 1_700_000_000_000);
		hub.handle({ type: 'worker:hello', workerId: 'w1', capabilities: ['stems'], concurrency: 1, version: '1' });
		hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
		const complete = (artifacts: object) =>
			hub.handle({ type: 'job:complete', workerId: 'w1', jobId: job.id, mediaUri: 'x', artifacts } as never);
		return { mediaById, discarded, complete };
	};
	const stems = { instrumental: 'derived/stems/m1-instrumental.flac', vocals: 'derived/stems/m1-vocals.flac' };

	test('a mix declared on the stems record is recorded, and its file is kept', () => {
		const h = hubWithRunningStems();
		h.complete({ stems: { ...stems, guideMix: 'derived/stems/m1-guidemix.flac' } });
		expect(h.mediaById.get('m1')!.guideMixRef).toBe('derived/stems/m1-guidemix.flac');
		expect(h.discarded).toEqual([]);
	});

	test('a mix beside the stems record is not read, so the old ref clears and its stale FILE goes too', () => {
		// Kept, the file is adopted again by the next boot's backfill though it was built from the replaced stems.
		const h = hubWithRunningStems();
		h.complete({ stems, guideMix: 'derived/stems/m1-guidemix.flac' });
		expect(h.mediaById.get('m1')!.guideMixRef).toBeUndefined();
		expect(h.discarded).toEqual(['m1']);
	});
});

describe('setMediaGuideMix ties the mix to the stem generation that produced it', () => {
	const withMix = () => {
		const map = new Map<string, Media>();
		map.set('m1', ready({ guideMixRef: guideMixKey('m1'), vocalsRef: 'derived/stems/m1-vocals.flac' }));
		return map;
	};

	test('a present ref is recorded', () => {
		const map = withMix();
		expect(setMediaGuideMix('m1', 'derived/stems/m1-guidemix.flac', map)).toBe(true);
		expect(map.get('m1')!.guideMixRef).toBe('derived/stems/m1-guidemix.flac');
	});

	test('an ABSENT ref CLEARS the old one — a stale mix must never survive new stems', () => {
		// A stems-upgrade overwrites both stem files in place, so preserving the ref when the mix encode fails
		// leaves the room playing a mix built from SUPERSEDED stems while instrumentalRef advertises the better
		// ones — unrecoverably, because the backfill then classifies the song `settled`.
		const map = withMix();
		expect(setMediaGuideMix('m1', undefined, map)).toBe(true);
		expect(map.get('m1')!.guideMixRef).toBeUndefined();
	});

	test('clearing leaves NO guide, and that is still safer than preserving a stale one', () => {
		// No guide until re-processing is still the right trade: a confidently-wrong guide is undiagnosable by ear.
		const map = withMix();
		setMediaGuideMix('m1', undefined, map);
		expect(guidePath(map.get('m1')!)).toEqual({ kind: 'none' });
	});

	test('an unknown media is a no-op, not a throw', () => {
		expect(setMediaGuideMix('nope', 'derived/stems/x-guidemix.flac', new Map())).toBe(false);
	});
});

describe('the meta/ round trip — a mix must survive a DB wipe', () => {
	test('exported with the row and imported back', () => {
		const back = afterWipe(ready({ guideMixRef: guideMixKey('m1'), vocalsRef: 'derived/stems/m1-vocals.flac' }));
		expect(back?.guideMixRef).toBe('derived/stems/m1-guidemix.flac');
	});

	test('an older file with no mix imports as absent', () => {
		const old = {
			id: 'm1',
			schema: 5,
			origin: { source: 'youtube', sourceRef: 'abc', fetchedAt: 1 },
			canonical: {
				artist: null,
				title: 'A Song',
				album: null,
				year: null,
				genre: [],
				language: null,
				durationSec: 200
			},
			provenance: {},
			artifacts: { audio: null, instrumental: 'derived/stems/m1-instrumental.flac', vocals: null, lyrics: null },
			library: { tags: [], addedAt: 1, playCount: 0, lastPlayedAt: null },
			raw: { uploader: null, rawTitle: 'A Song', thumbnail: null }
		};
		const x = exportFromFile('m1', old);
		expect(x?.media.instrumentalRef).toBe('derived/stems/m1-instrumental.flac');
		expect(x?.media.guideMixRef).toBeNull();
	});
});

describe('retention counts and frees it', () => {
	test('the STORED ref is enumerated even when it differs from the id-derived key', () => {
		// A ref that does NOT match the id-derived key is the only case the `m.guideMixRef` arm exists for.
		const m = ready({ guideMixRef: 'derived/stems/legacy-name-guidemix.flac' });
		expect(derivedRefsOf(m)).toContain('derived/stems/legacy-name-guidemix.flac');
	});

	test('the id-derived key is enumerated even when no ref was recorded', () => {
		// A mix whose completion frame never landed is still on disk; the caller's existsSync skips absent ones.
		expect(derivedRefsOf(ready())).toContain('derived/stems/m1-guidemix.flac');
	});
});
