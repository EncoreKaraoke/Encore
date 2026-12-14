// Play tracking — the recency signal retention's LRU eviction needs. Before this,
// `library.lastPlayedAt` existed in the sidecar but nothing incremented it, so eviction fell back to
// `addedAt`: a song added months ago and sung weekly would be dropped before one added yesterday and
// never played. Exactly backwards.
import { describe, expect, it } from 'bun:test';
import { PlayTracker } from '$lib/server/media/plays';
import { MediaRepository } from '$lib/server/media/repository';
import { migratedDb } from '$lib/server/db/test-db';

const entry = (id: string, mediaId: string) => ({ id, mediaId });

function harness() {
	const plays: Array<{ mediaId: string; entryId: string }> = [];
	const tracker = new PlayTracker((mediaId, entryId) => plays.push({ mediaId, entryId }));
	return { plays, tracker };
}

describe('PlayTracker', () => {
	it('records a play when a song starts', () => {
		const { plays, tracker } = harness();
		tracker.onNowPlaying(entry('e1', 'm1'));
		expect(plays).toEqual([{ mediaId: 'm1', entryId: 'e1' }]);
	});

	it('does NOT double-count a re-emitted nowplaying', () => {
		// This is the reason the tracker exists rather than counting at the call site: nowplaying is
		// re-broadcast without a change whenever a process finishes, so the TV preloads the ready song.
		// Counting every emit would inflate the CURRENT song's plays each time an unrelated song processed.
		const { plays, tracker } = harness();
		tracker.onNowPlaying(entry('e1', 'm1'));
		tracker.onNowPlaying(entry('e1', 'm1'));
		tracker.onNowPlaying(entry('e1', 'm1'));
		expect(plays).toHaveLength(1);
	});

	it('counts each song as the room advances', () => {
		const { plays, tracker } = harness();
		tracker.onNowPlaying(entry('e1', 'm1'));
		tracker.onNowPlaying(entry('e2', 'm2'));
		tracker.onNowPlaying(entry('e3', 'm1')); // same SONG, different entry — a real second play
		expect(plays.map((p) => p.mediaId)).toEqual(['m1', 'm2', 'm1']);
	});

	it('dedupes on ENTRY, so the same song queued twice counts twice', () => {
		// Deduping on mediaId would silently under-count a crowd favourite sung by two people.
		const { plays, tracker } = harness();
		tracker.onNowPlaying(entry('e1', 'popular'));
		tracker.onNowPlaying(entry('e2', 'popular'));
		expect(plays).toHaveLength(2);
	});

	it('nothing-playing records no play, and clears so a restart counts again', () => {
		const { plays, tracker } = harness();
		tracker.onNowPlaying(entry('e1', 'm1'));
		tracker.onNowPlaying(null); // queue drained
		expect(plays).toHaveLength(1);
		expect(tracker.lastCountedEntryId()).toBeNull();

		tracker.onNowPlaying(entry('e1', 'm1')); // same entry restarted — a fresh play, not a dupe
		expect(plays).toHaveLength(2);
	});

	it('an idle room emitting repeatedly records nothing', () => {
		const { plays, tracker } = harness();
		tracker.onNowPlaying(null);
		tracker.onNowPlaying(null);
		expect(plays).toEqual([]);
	});
});

describe('MediaRepository.bumpPlay', () => {
	it('increments the count and stamps the time, and records nothing for an unknown song', () => {
		const repo = new MediaRepository(migratedDb());
		repo.upsert({ id: 'm1', source: 'youtube', sourceRef: 'v', title: 't', durationSec: 1, stemStatus: 'none' });
		repo.bumpPlay('m1', 500);
		repo.bumpPlay('m1', 1000);
		repo.bumpPlay('nope', 1000);
		expect(repo.libraryOf('m1')).toMatchObject({ playCount: 2, lastPlayedAt: 1000 });
		expect(repo.libraryOf('nope')).toBeUndefined();
	});
});

describe('MediaRepository.librariesById', () => {
	it('gives every song the same plays, times and Keep that libraryOf gives it', () => {
		// The eviction pass and the size reads use the one select in place of libraryOf per song.
		const repo = new MediaRepository(migratedDb());
		for (const id of ['m1', 'm2', 'm3'])
			repo.upsert({ id, source: 'youtube', sourceRef: id, title: id, durationSec: 1, stemStatus: 'none' });
		repo.bumpPlay('m1', 500);
		repo.bumpPlay('m1', 1000);
		repo.setKept('m2', true);
		const all = repo.librariesById();
		expect([...all.keys()].sort()).toEqual(['m1', 'm2', 'm3']);
		for (const id of ['m1', 'm2', 'm3']) expect(all.get(id)).toEqual(repo.libraryOf(id)!);
		expect(all.get('m1')).toMatchObject({ playCount: 2, lastPlayedAt: 1000, kept: false });
		expect(all.get('m2')?.kept).toBe(true);
	});
});

describe('the LRU signal this feeds', () => {
	it('a frequently-played old song now outranks a never-played new one', async () => {
		// The concrete regression: planEviction sorts by lastUsedAt. With addedAt as the only signal the
		// old song lost; with lastPlayedAt populated it wins.
		const { planEviction } = await import('$lib/server/media/retention');
		const oldButLoved = { mediaId: 'loved', derivedBytes: 100, lastUsedAt: 9_000 }; // played recently
		const newButIgnored = { mediaId: 'ignored', derivedBytes: 100, lastUsedAt: 1_000 }; // added later, never played
		expect(planEviction([oldButLoved, newButIgnored], 100)).toEqual(['ignored']);
	});
});
