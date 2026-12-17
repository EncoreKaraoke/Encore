// S-07 Party's over: the copy and variants from the fixture rooms (S-07-AT-05) and a cold load's view.
import { expect, test } from 'bun:test';
import { SvelteMap } from 'svelte/reactivity';
import type { MeView, Person, RoomView } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import { endedCopy, liveSource, settledAs, viewSource } from '$lib/client/moment/ended';
import { en } from '$lib/copy/en';
import { SEP } from '$lib/copy/sep';

/** The party store's fields `liveSource` reads, from a fixture room as the socket would deliver it. */
function store(at: 'finale' | 'late', state: string) {
	const s = buildFixture({ at, states: [state as never], overrides: {} }, Date.parse('2026-12-05T23:30:00Z')).snapshot;
	return {
		room: s.room as unknown as RoomView,
		me: s.me as MeView,
		people: new SvelteMap<string, Person>(s.people.map((p) => [p.singerId, p])),
		recap: s.recap
	};
}

test('S-07-AT-05: at finale Alex ended it, you sang Valerie, and the night line is the recap', () => {
	const copy = endedCopy(liveSource(store('finale', 'ended'))!);
	expect(copy).toEqual({
		saved: false,
		sign: "Party's over",
		lead: 'Alex ended the night. Thanks for singing, Sam.',
		facts: {
			sang: `You sang Valerie${SEP}7 people cheered`,
			night: `10 songs${SEP}7 singers${SEP}56 cheers`,
			loud: { title: 'Mr Brightside', people: 7 }
		}
	});
	const l = en.state.ended.loudest(7);
	expect(`${l.lead}Mr Brightside${l.tail}`).toBe(`Loudest: Mr Brightside${SEP}7 people`);
});

test('S-07-AT-05: at late you did not sing, so you cheered everyone on', () => {
	const guest = liveSource(store('late', 'ended'))!;
	const copy = endedCopy(guest);
	expect(copy.facts?.sang).toBe('You cheered everyone on');
	expect(copy.facts?.night).toBe(`9 songs${SEP}6 singers${SEP}49 cheers`);
	// #5279: a zero count is left out.
	const quiet = endedCopy({ ...guest, recap: { ...guest.recap!, songs: 2, singers: 2, cheers: 0 } });
	expect(quiet.facts?.night).toBe(`2 songs${SEP}2 singers`);
});

test('S-07-AT-11 (DL-BLD-317): one song by one singer with one cheer reads "1 cheer" and "1 person cheered"', () => {
	const guest = liveSource(store('late', 'ended'))!;
	const one = endedCopy({ ...guest, recap: { ...guest.recap!, songs: 1, singers: 1, cheers: 1 } });
	expect(one.facts?.night).toBe(`1 song${SEP}1 singer${SEP}1 cheer`);
	expect(en.state.ended.youSang('Valerie', 1)).toBe(`You sang Valerie${SEP}1 person cheered`);
});

test('ended-kept keeps the copy and marks the phone kept; ended-by-me is Night saved, with the minute', () => {
	const kept = liveSource(store('finale', 'ended-kept'))!;
	expect(kept.kept).toBe(true);
	const mine = liveSource(store('finale', 'ended-by-me'))!;
	expect(mine.byMe).toBe(true);
	expect(mine.undoUntil).toBe(Date.parse('2026-12-05T23:31:00Z'));
	expect(endedCopy(mine)).toEqual({
		saved: true,
		sign: 'Night saved',
		lead: `10 songs${SEP}7 singers${SEP}56 cheers`,
		facts: null
	});
});

test('#5089 H-09 §3: Night saved with nobody sung says you ended it (DL-BLD-320), never "Sam ended the night" to Sam', () => {
	const mine = liveSource(store('finale', 'ended-by-me'))!;
	const copy = endedCopy({ ...mine, recap: { ...mine.recap!, songs: 0, cheers: 0 } });
	expect(copy).toEqual({
		saved: true,
		sign: 'Night saved',
		lead: 'You ended the night. Thanks for coming.',
		facts: null
	});
	// No recap yet: no line at all, rather than a third-person one.
	expect(endedCopy({ ...mine, recap: null }).lead).toBe('');
});

test('nobody sang: thanks for coming, no facts; nobody known ended it: Someone; no live end: null', () => {
	const base = liveSource(store('finale', 'ended'))!;
	const none = endedCopy({ ...base, recap: { ...base.recap!, songs: 0 }, byName: '' });
	expect(none).toMatchObject({ lead: 'Someone ended the night. Thanks for coming.', facts: null });
	const s = store('finale', 'paused');
	expect(liveSource(s)).toBeNull();
});

test('a cold view: the server names who ended it; with no name of yours it thanks you for coming', () => {
	const base = liveSource(store('finale', 'ended'))!;
	const view = {
		nightId: 'n1',
		at: '2026-12-05T23:30:00.000Z',
		by: { singerId: 'alex' },
		byMe: false,
		byFirstName: 'Alex',
		undoUntil: null,
		recap: base.recap!,
		tonight: base.tonight,
		kept: true
	};
	expect(viewSource(view, 'Sam')).toMatchObject({ byName: 'Alex', meName: 'Sam', undoUntil: null, kept: true });
	expect(endedCopy(viewSource(view, 'Sam')).lead).toBe('Alex ended the night. Thanks for singing, Sam.');
	expect(endedCopy(viewSource(view, null)).lead).toBe('Alex ended the night. Thanks for coming.');
});

test("a fixture's /ended load reads as the live room does, for each state", () => {
	for (const state of ['ended', 'ended-kept', 'ended-by-me']) {
		const room = buildFixture(
			{ at: 'finale', states: [state as never], overrides: {} },
			Date.parse('2026-12-05T23:30:00Z')
		);
		const page = room.ended!;
		expect(endedCopy(viewSource(page.ended!, page.meName)), state).toEqual(
			endedCopy(liveSource(store('finale', state))!)
		);
		expect(viewSource(page.ended!, page.meName).kept, state).toBe(state === 'ended-kept');
	}
	expect(buildFixture({ at: 'finale', states: [], overrides: {} }, 0).ended).toBeUndefined();
});

test('two songs of yours read once each, oldest first, with the most people who cheered one', () => {
	const base = liveSource(store('finale', 'ended'))!;
	const song = (title: string) => ({ id: title, title, artist: 'x', signColour: 'pink' as const });
	const tonight = [
		{ songId: 'b', song: song('Valerie'), cheers: 3 },
		{ songId: 'a', song: song('Toxic'), cheers: 6 },
		{ songId: 'a', song: song('Toxic'), cheers: 0 }
	];
	expect(endedCopy({ ...base, tonight }).facts?.sang).toBe(`You sang Toxic and Valerie${SEP}6 people cheered`);
	const quiet = tonight.map((p) => ({ ...p, cheers: 0 }));
	expect(endedCopy({ ...base, tonight: quiet }).facts?.sang).toBe('You sang Toxic and Valerie');
});

test('#4984 an Undo that leaves an earlier night behind reads as undone, not as that night closing', () => {
	const at = '2026-12-05T23:30:00.000Z';
	expect(settledAs({ ok: true, data: { at } }, at)).toBe('closed');
	expect(settledAs({ ok: true, data: { at: '2026-12-05T21:00:00.000Z' } }, at)).toBe('undone');
	expect(settledAs({ ok: false, code: 'not_found' }, at)).toBe('undone');
	// A dropped request or a 5xx says nothing about which it was.
	expect(settledAs({ ok: false, code: 'network' }, at)).toBe('retry');
	expect(settledAs({ ok: false, code: 'internal' }, at)).toBe('retry');
});
