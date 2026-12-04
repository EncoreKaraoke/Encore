// The Your songs row's sub-line, only what is not zero, in guest words; and the tab's cache, one singer's alone.
import { test, expect, afterEach } from 'bun:test';
import {
	cachedYourSongs,
	forgetYourSongs,
	loadYourSongs,
	withSaveBack,
	withoutSave,
	yourSongBadges,
	type YourSong,
	type YourSongs
} from '$lib/your-songs';

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
	forgetYourSongs();
});
// The list is rebuilt from the D-35 nights routes (DL-BLD-53): `/api/me/nights` names the ended nights, each gives its
// songs, and `/api/me/nights/tonight` tonight's.
const sung = { id: 'm1', title: "Alice's song", artist: '' };
const ALICE_NIGHTS = { ok: true, data: { keep: true, count: 1, nights: [{ id: 'n1' }] } };
const json = (v: unknown) => new Response(JSON.stringify(v));
/** `nights` answers the list (a Response, or a promise the test resolves); n1 is two of Alice's songs, tonight one. */
const serve = (nights: Response | Promise<Response>, mine = [{ songId: 'm1', song: sung, cheers: 0 }]) => {
	globalThis.fetch = (async (url: string) =>
		url === '/api/me/nights'
			? nights
			: url === '/api/me/nights/tonight'
				? json({ ok: true, data: { mine } })
				: json({ ok: true, data: { songs: [sung, sung] } })) as unknown as typeof fetch;
};
const answer = () => serve(json(ALICE_NIGHTS));
const alices: YourSongs = {
	songs: [
		{
			mediaId: 'm1',
			title: "Alice's song",
			artist: null,
			sung: 3,
			lastSungAt: null,
			keyShift: null,
			guideLevel: null,
			saved: null,
			media: null
		}
	],
	canKeep: false
};

test("Alice, then Leave, then Bob on the same phone: Bob's cache holds nothing of Alice's", async () => {
	answer();
	expect(await loadYourSongs('alice')).toEqual(alices);
	expect(cachedYourSongs('alice')).toEqual(alices);
	// Another singer never reads it, left or not.
	expect(cachedYourSongs('bob')).toBeNull();
	// Leave: no one joined, so the page forgets it.
	forgetYourSongs();
	expect(cachedYourSongs('alice')).toBeNull();
	expect(cachedYourSongs('bob')).toBeNull();
	expect(cachedYourSongs(undefined)).toBeNull();
});

test('no singer, no request', async () => {
	let asked = 0;
	globalThis.fetch = (async () => (asked++, new Response('{}'))) as unknown as typeof fetch;
	expect(await loadYourSongs(undefined)).toBeNull();
	expect(asked).toBe(0);
});

test('an answer that lands after a Leave, or after a later load for someone else, is not kept', async () => {
	let land = (_: Response) => {};
	const pending = (mine?: []) => serve(new Promise<Response>((r) => (land = r)), mine);
	pending();
	const late = loadYourSongs('alice');
	forgetYourSongs();
	land(json(ALICE_NIGHTS));
	await late;
	expect(cachedYourSongs('alice')).toBeNull();

	pending();
	const alicesLoad = loadYourSongs('alice');
	const aliceLands = land;
	pending([]);
	const bobsLoad = loadYourSongs('bob');
	aliceLands(json(ALICE_NIGHTS));
	await alicesLoad;
	expect(cachedYourSongs('alice')).toBeNull();
	land(json({ ok: true, data: { keep: true, count: 0, nights: [] } }));
	await bobsLoad;
	expect(cachedYourSongs('bob')).toEqual({ songs: [], canKeep: false });
});

// The chips as a screen reader hears them, and as they show.
const row = (o: Partial<Parameters<typeof yourSongBadges>[0]> = {}) =>
	yourSongBadges({ keyShift: null, guideLevel: null, sung: 0, saved: null, ...o });
const said = (o: Parameters<typeof row>[0]) => row(o).map((b) => b.label);
const shown = (o: Parameters<typeof row>[0]) => row(o).map((b) => b.text);

test('a saved song you never sang has no chip: its heart key says it is saved', () => {
	expect(row({ saved: { id: 's', savedAt: 1 } })).toEqual([]);
});

test('the key shows as −2 or +1 and says keys up or down, one key singular', () => {
	expect(shown({ keyShift: -2, sung: 3 })).toEqual(['−2', '×3']);
	expect(said({ keyShift: -2, sung: 3 })).toEqual(['2 keys down', 'sung 3 times']);
	expect(said({ keyShift: 1, sung: 1 })).toEqual(['1 key up']);
});

test('the guide shows only when it is on, by its preset name', () => {
	expect(said({ guideLevel: 0.3, sung: 1 })).toEqual(['guide low']);
	expect(shown({ guideLevel: 1, sung: 1 })).toEqual(['Full']);
	expect(said({ guideLevel: 0, sung: 1 })).toEqual([]);
	// A level the song page's slider set between presets still says the guide is on.
	expect(said({ guideLevel: 0.6, sung: 1 })).toEqual(['guide on']);
});

// #1541: two removals in flight, the first refused. Only the refused one comes back.
const song = (id: string, sung: number): YourSong => ({
	mediaId: `m-${id}`,
	title: id,
	artist: null,
	sung,
	lastSungAt: null,
	keyShift: null,
	guideLevel: null,
	saved: { id: `s-${id}`, savedAt: 1 },
	media: null
});

test('a refused removal puts back only its own song, not another removal still in flight', () => {
	const a = song('A', 0);
	const b = song('B', 0);
	const c = song('C', 0);
	const start: YourSongs = { songs: [a, b, c], canKeep: false };
	// Tap A, then B, before A's answer lands; then A's DELETE is refused and B's succeeds.
	const afterA = withoutSave(start, a);
	const afterB = withoutSave(afterA, b);
	expect(afterB.songs.map((s) => s.title)).toEqual(['C']);
	const reverted = withSaveBack(afterB, a, start);
	expect(reverted.songs.map((s) => s.title)).toEqual(['A', 'C']);
	expect(reverted.songs.find((s) => s.title === 'B')).toBeUndefined();
});

const titles = (l: YourSongs) => l.songs.map((s) => s.title);

test('tap B, then A, both refused, B answered first: the list reads A, B, C (#1570)', () => {
	const [a, b, c] = [song('A', 0), song('B', 0), song('C', 0)];
	const loaded: YourSongs = { songs: [a, b, c], canKeep: false };
	const afterBoth = withoutSave(withoutSave(loaded, b), a);
	expect(titles(withSaveBack(withSaveBack(afterBoth, b, loaded), a, loaded))).toEqual(['A', 'B', 'C']);
});

test('two refused removals come back in the list order, for every tap order and answer order (#1570)', () => {
	const [a, b, c] = [song('A', 0), song('B', 0), song('C', 0)];
	const loaded: YourSongs = { songs: [a, b, c], canKeep: false };
	const pairs = [a, b, c].flatMap((x) => [a, b, c].filter((y) => y !== x).map((y) => [x, y] as const));
	for (const [first, second] of pairs)
		for (const answers of [
			[first, second],
			[second, first]
		]) {
			const tapped = withoutSave(withoutSave(loaded, first), second);
			const back = answers.reduce((l, s) => withSaveBack(l, s, loaded), tapped);
			expect([first.title, second.title, answers[0]!.title, titles(back)]).toEqual([
				first.title,
				second.title,
				answers[0]!.title,
				['A', 'B', 'C']
			]);
		}
	// The last song of the list goes back at the end.
	expect(titles(withSaveBack(withoutSave(loaded, c), c, loaded))).toEqual(['A', 'B', 'C']);
});

test('a refused removal of a sung song gives back its heart in place, and never twice', () => {
	const a = song('A', 2);
	const b = song('B', 1);
	const start: YourSongs = { songs: [a, b], canKeep: false };
	const afterBoth = withoutSave(withoutSave(start, a), b);
	// Sung songs stay in the list, unsaved.
	expect(afterBoth.songs.map((s) => [s.title, s.saved])).toEqual([
		['A', null],
		['B', null]
	]);
	const reverted = withSaveBack(afterBoth, a, start);
	expect(reverted.songs.map((s) => [s.title, s.saved?.id ?? null])).toEqual([
		['A', 's-A'],
		['B', null]
	]);
	// A refresh that already brought A's save back is left alone.
	expect(withSaveBack(reverted, a, start)).toBe(reverted);
});
