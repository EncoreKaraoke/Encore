// G-34 Your night's card rules (night.ts): a past night's five (or four, with no duet), and tonight's, sang or not.
import { expect, test } from 'bun:test';
import type { NightRecap, TonightRecap } from '$lib/contract/nights';
import type { RecapSong, Song } from '$lib/contract';
import { pastCards, tonightCards } from '$lib/client/you/night';
import { SEP } from '$lib/copy/sep';

const song = (id: string, title: string): Song => ({
	id,
	title,
	artist: 'A',
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: true,
	signColour: 'pink'
});
const rsong = (id: string, title: string): RecapSong => ({ id, title, artist: 'A', signColour: 'pink' });
const names: Record<string, string> = { mina: 'Mina', jo: 'Jo', sam: 'Sam' };
const nameOf = (p: { singerId: string }) => names[p.singerId] ?? '?';

const past = (over: Partial<NightRecap> = {}): NightRecap => ({
	id: 'n-oct',
	date: 'Sat 14 Nov',
	place: "Priya's flat",
	songs: [song('valerie', 'Valerie'), song('jolene', 'Jolene')],
	cheers: 21,
	cheersUnit: 'people',
	bestSongId: 'jolene',
	with: { singerId: 'mina' },
	top: 'Mr. Brightside',
	singers: 7,
	...over
});

test('a past night: who and where, what you sang, the cheers, the duet, the top song; no duet, four cards', () => {
	expect(pastCards(past(), nameOf).map((c) => [c.label, c.big, c.sub, c.colour])).toEqual([
		['Your night', 'Sat 14 Nov', "Priya's flat", 'primary'],
		['You sang', '2 songs', `Valerie${SEP}Jolene`, 'add'],
		// A saved night counts people (D-06): "21 people", the #4980 ruling on G-34.
		['The room cheered', '21 people', 'Most for Jolene', 'cheer'],
		['You sang with', 'Mina', 'A duet', 'late'],
		["The room's top song", 'Mr. Brightside', '7 singers', 'primary']
	]);
	const solo = pastCards(past({ with: undefined, cheers: 0, place: '' }), nameOf);
	expect(solo).toHaveLength(4);
	expect(solo[0]!.sub).toBe('a party');
	expect([solo[2]!.label, solo[2]!.big, solo[2]!.sub]).toEqual(['The room heard you', 'Thanks for singing', 'Jolene']);
});

const room = (over: Partial<TonightRecap['room']> = {}): TonightRecap['room'] => ({
	songs: 9,
	singers: 6,
	people: 8,
	cheers: 40,
	loud: {
		turnId: 't1',
		songId: 'brightside',
		song: rsong('brightside', 'Mr. Brightside'),
		singer: { singerId: 'jo' },
		cheers: 7
	},
	duets: [],
	firsts: [],
	privateCount: 0,
	...over
});

test("tonight, Sam didn't sing: Not this time, no best card; the loudest names its singer and the room", () => {
	const cards = tonightCards({ room: room(), mine: [] }, { name: 'Encore!', meId: 'sam' }, nameOf);
	expect(cards.map((c) => [c.label, c.big, c.sub])).toEqual([
		['Your night', 'Tonight', 'Encore!'],
		['You sang', 'Not this time', 'You cheered the room on instead'],
		["The night's loudest", 'Mr. Brightside', `Jo${SEP}7 people cheered${SEP}6 singers, 8 here`]
	]);
});

test('tonight, Sam sang: the best is the most cheered; a duet card; "You" when the loudest is yours; no cheers is heard', () => {
	const mine: TonightRecap['mine'] = [
		{ songId: 'valerie', song: rsong('valerie', 'Valerie'), cheers: 3 },
		{ songId: 'shallow', song: rsong('shallow', 'Shallow'), cheers: 5, partner: { singerId: 'mina' } }
	];
	const loud = { ...room().loud!, singer: { singerId: 'sam' }, song: rsong('shallow', 'Shallow'), cheers: 5 };
	const cards = tonightCards({ room: room({ loud }), mine }, { name: 'Encore!', meId: 'sam' }, nameOf);
	expect(cards.map((c) => [c.label, c.big, c.sub])).toEqual([
		['Your night', 'Tonight', 'Encore!'],
		['You sang', '2 songs', `Valerie${SEP}Shallow`],
		['The room cheered', '5 people', 'for Shallow'],
		['You sang with', 'Mina', 'Shallow'],
		["The night's loudest", 'Shallow', `You${SEP}5 people cheered${SEP}6 singers, 8 here`]
	]);
	const quiet = tonightCards(
		{ room: room({ loud: null }), mine: [{ songId: 'v', song: rsong('v', 'Valerie'), cheers: 0 }] },
		{ name: 'Encore!', meId: 'sam' },
		nameOf
	);
	expect(quiet.map((c) => c.label)).toEqual(['Your night', 'You sang', 'The room heard you']);
});
