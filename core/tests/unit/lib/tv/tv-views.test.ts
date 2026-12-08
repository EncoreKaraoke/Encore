// #3840: the views every TV screen reads (notices, host, next up, a person) come from the page's one store, with one
// `personOf`, and follow the snapshot as it changes.
import '../party/svelte-module';
import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import { buildTvSnapshot } from '$lib/server/tv/tv-snapshot';
import { personOf } from '$lib/tv/person';

const { TvStore, TvViews } = await import('$lib/tv/tv-store.svelte');

const NOW = Date.parse('2026-12-05T21:00:00Z');
function tvAt(at: 'theo' | 'jo'): TvSnapshot {
	// Alex hosts, so the host chip has someone to name.
	const f = buildFixture({ at, states: [], overrides: { host: 'alex' } }, NOW);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' })
	});
}

test('the store derives the host, next up and a person from its snapshot, the host marked as such', () => {
	const tv = tvAt('theo');
	const hostId = tv.here.host?.by.singerId;
	expect(hostId).toBeDefined();
	const { views } = new TvStore({ tv, epoch: 'e1', rev: 1 });
	expect(views.host).toMatchObject({ id: hostId, firstName: tv.people[hostId!]!.firstName, isHost: true });
	expect(views.nextUp?.id).toBe(tv.nextUp?.id);
	expect(views.nextUp?.singer.id).toBe(tv.nextUp?.singer.singerId);
	const other = Object.keys(tv.people).find((id) => id !== hostId)!;
	expect(views.person(other)).toMatchObject({ id: other, isHost: false });
	expect(views.person('nobody')).toBeNull();
	expect(views.notices).toEqual([]);
});

test('a newer snapshot moves every view with it', () => {
	const store = new TvStore({ tv: tvAt('theo'), epoch: 'e1', rev: 1 });
	const jo = tvAt('jo');
	store.snapshot(jo, 'e1', 2);
	expect(store.views.nextUp?.id).toBe(jo.nextUp?.id);
	expect(store.views.host?.id).toBe(jo.here.host?.by.singerId);
});

test('a screen drawn alone reads the same views over its own snapshot; none at all before the first', () => {
	const tv = tvAt('theo');
	expect(new TvViews(() => tv).host).toEqual(new TvStore({ tv, epoch: 'e1', rev: 1 }).views.host);
	const empty = new TvViews(() => null);
	expect([empty.host, empty.nextUp, empty.notices, empty.person('x')]).toEqual([null, null, [], null]);
});

test('one personOf: the host is marked only when the host is named, an unknown id is null', () => {
	const people = { a: { firstName: 'Ana', slot: 1 } } as TvSnapshot['people'];
	expect(personOf(people, 'a')).toMatchObject({ firstName: 'Ana', slot: 1, isHost: false });
	expect(personOf(people, 'a', 'a')?.isHost).toBe(true);
	expect(personOf(people, 'b', 'b')).toBeNull();
	expect(personOf(people, undefined)).toBeNull();
});
