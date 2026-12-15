import { describe, expect, test } from 'bun:test';
import type { MyStatus, NowView, PersonView } from '$lib/party/types';
import { en } from '$lib/copy/en';
import { SEP } from '$lib/copy/sep';
import { pill, type PillInput } from '$lib/client/nowbar/pill';
import { overTurnOf } from '$lib/client/nowbar/from-party';

// ENC-DS-101 (02 C1, DL-BLD-09): line 1 keeps "singer · song" (+ " · Paused"); line 2 follows Offline (your place
// only, #4080) > TV reconnecting
// > Singing > You're next > In line > the rest, "Setup: 2 to fix" lowest; no Clap while Offline or TV reconnecting.

const person = (firstName: string): PersonView => ({
	id: `p-${firstName}`,
	name: firstName,
	firstName,
	slot: 2,
	here: true,
	away: false,
	isHost: false,
	joinedAt: '2026-12-04T20:00:00Z',
	sungTonight: 0
});
const song = (title: string, partner: PersonView | null = null): NowView => ({
	turnId: 't-1',
	singer: person('Theo'),
	partner,
	song: {
		id: 's',
		title,
		artist: 'A',
		durationSec: 200,
		state: 'ready',
		duet: !!partner,
		signColour: 'pink',
		tags: []
	},
	state: 'playing',
	startedAt: null,
	positionSec: 0,
	positionAt: '2026-12-04T21:00:00Z',
	durationSec: 200,
	keyShift: 0,
	guideLevel: null,
	lyricsUrl: null,
	canKey: false
});
const browsing: MyStatus = { kind: 'browsing' };
const third: MyStatus = { kind: 'in-line', place: 3, etaMin: 10 };
const next: MyStatus = { kind: 'next', place: 1 };
const singing: MyStatus = { kind: 'singing', leftSec: 134 };
const base: PillInput = {
	now: song('Mr Brightside'),
	me: browsing,
	room: { started: true, toFix: 0 },
	paused: false,
	connection: 'online',
	tv: 'ok'
};
const l2 = (i: Partial<PillInput>) => {
	const l = pill({ ...base, ...i }).line2;
	return l.strong + l.rest;
};

describe('line 1', () => {
	test("names the song by its title, never its id (an untagged file's title is its file name, server-side)", () => {
		const now = song('Valerie');
		now.song.id = 'media-7f3a9c';
		const p = pill({ ...base, now });
		expect(p.line1).toBe(`Theo${SEP}Valerie`);
		expect(p.line1 + p.aria).not.toContain('media-7f3a9c');
	});

	test('reads "singer · song", " · Paused" while paused, and both duet names', () => {
		expect(pill(base).line1).toBe(`Theo${SEP}Mr Brightside`);
		expect(pill({ ...base, paused: true }).line1).toBe(`Theo${SEP}Mr Brightside${SEP}Paused`);
		expect(pill({ ...base, now: song('Shallow', person('Priya')) }).line1).toBe(`Theo + Priya${SEP}Shallow`);
	});
	test("#5495: your own song is the mini-bar: You're singing, then the song and its time left, and End", () => {
		const mine = pill({ ...base, me: singing, meId: 'p-Theo' });
		expect(mine).toMatchObject({ line1: en.turn.singing.tag, action: 'end', forRoom: false });
		expect(mine.line2.strong + mine.line2.rest).toBe(en.nowbar.singingSong('Mr Brightside', '2:14'));
		expect(mine.aria).toBe(en.nowbar.pillAriaSinging(en.nowbar.singingSong('Mr Brightside', '2:14')));
		// Paused says so after the title; the time holds.
		expect(l2({ me: singing, paused: true })).toBe(en.nowbar.singingSong(`Mr Brightside${SEP}Paused`, '2:14'));
		// A duet: both phones say it; only the singer's has End (DL-OWN-11).
		const duet = { ...base, now: song('Shallow', person('Priya')), me: singing };
		expect(pill({ ...duet, meId: 'p-Theo' })).toMatchObject({ line1: en.turn.singing.tag, action: 'end' });
		expect(pill({ ...duet, meId: 'p-Priya' })).toMatchObject({ line1: en.turn.singing.tag, action: null });
		// End doesn't queue: offline there is none. TV reconnecting keeps it (the server still ends the song).
		expect(pill({ ...base, me: singing, connection: 'reconnecting' }).action).toBeNull();
		expect(pill({ ...base, me: singing, tv: 'reconnecting' }).action).toBe('end');
	});
	test('keeps the last known song while offline and only "Nobody\'s singing" replaces it', () => {
		expect(pill({ ...base, connection: 'reconnecting', paused: true }).line1).toBe(
			`Theo${SEP}Mr Brightside${SEP}Paused`
		);
		expect(pill({ ...base, now: null }).line1).toBe(en.nowbar.nobody);
		// G-18 §5: before the party, whoever is in the line.
		const pre = pill({ ...base, now: null, me: third, room: { started: false, toFix: 2 } });
		expect(pre.line1).toBe(en.nowbar.preParty);
		expect(pre.action).toBeNull();
		expect(pre.aria).toBe(en.nowbar.pillAriaPre(en.nowbar.setupToFix(2)));
	});
});

describe('line 2 precedence: each overlapping pair shows the higher one', () => {
	const cases: [string, Partial<PillInput>, string][] = [
		['Offline over TV reconnecting', { connection: 'reconnecting', tv: 'reconnecting', me: third }, "You're still 3rd"],
		['Offline over Singing', { connection: 'reconnecting', me: singing }, ''],
		['TV reconnecting over Singing', { tv: 'reconnecting', me: singing }, en.nowbar.tvReconnecting],
		["TV reconnecting over You're next", { tv: 'reconnecting', me: next }, en.nowbar.tvReconnecting],
		["Singing over You're next", { me: { ...singing, place: 1 } }, en.nowbar.singingSong('Mr Brightside', '2:14')],
		["You're next over In line: whose song it follows", { me: next }, en.nowbar.afterSong('Theo')],
		["You're next and ready", { me: { ...next, ready: true } }, en.nowbar.afterSong('Theo') + en.nowbar.readySuffix],
		["You're next with nobody on", { me: next, now: null }, en.nowbar.youreNext],
		["Can't make your song over You're next (D-11)", { me: { ...next, problem: 'failed' } }, en.nowbar.cantMake],
		["Held over You're next (D-12)", { me: { ...next, problem: 'held' } }, en.nowbar.held],
		[
			'TV reconnecting over a held song',
			{ tv: 'reconnecting', me: { ...next, problem: 'held' } },
			en.nowbar.tvReconnecting
		],
		['In line over Browsing', { me: third }, en.nowbar.you3rd(3, 10)],
		['Browsing while a song plays', {}, en.nowbar.notInLine],
		['Out of the line', { me: { kind: 'out' } }, en.nowbar.outKept],
		// #5195: Nobody's singing has no second line.
		['Nobody singing', { now: null }, ''],
		[
			'Pre-party setup over In line (G-18 §5, the prototype)',
			{ now: null, room: { started: false, toFix: 2 }, me: third },
			en.nowbar.setupToFix(2)
		],
		[
			'Offline over pre-party setup',
			{ connection: 'reconnecting', now: null, room: { started: false, toFix: 2 }, me: third },
			"You're still 3rd"
		],
		['Pre-party setup, nobody in the line', { now: null, room: { started: false, toFix: 2 } }, en.nowbar.setupToFix(2)],
		['Pre-party ready', { now: null, room: { started: false, toFix: 0 } }, en.nowbar.readyToStart]
	];
	test.each(cases)('%s', (_, input, want) => expect(l2(input)).toBe(want));

	test("a next song that can't be made has no I'm ready and no pink: nothing to get ready for", () => {
		for (const problem of ['failed', 'held'] as const) {
			const p = pill({ ...base, me: { ...next, problem } });
			expect([p.action, p.tone, p.signLine1]).toEqual([null, null, false]);
			expect(p.opens).toBe('line');
		}
	});

	// #4080: the banner says Reconnecting and Connected; the bar doesn't repeat them, though its name still does.
	test('offline keeps the place only when you are in the line', () => {
		expect(l2({ connection: 'reconnecting' })).toBe('');
		expect(l2({ connection: 'reconnecting', me: next })).toBe(en.state.conn.pillPlace(1));
		expect(pill({ ...base, now: null, connection: 'reconnecting', me: next }).aria).toBe(
			en.nowbar.pillAriaNobody(`${en.state.conn.chip}${SEP}${en.state.conn.pillPlace(1)}`)
		);
	});
	test('the 2 s after a reconnect reads as online', () => {
		expect(l2({ connection: 'back', me: third })).toBe(en.nowbar.you3rd(3, 10));
	});
	test('nobody singing has no second line (#5195: the Add buttons say it)', () => {
		expect(pill({ ...base, now: null }).line2).toEqual({ strong: '', rest: '' });
	});
});

test("G-18: a failed song on stage is Nobody's singing, with no Clap and no singer, until the swap plays (D-11)", () => {
	const p = pill({ ...base, now: { ...song('Valerie'), state: 'failed' } });
	expect(p.line1).toBe(en.nowbar.nobody);
	expect(p.action).toBeNull();
	expect(p.singer).toBe('');
	expect(p.aria).toBe(en.nowbar.pillAriaNobody(p.line2.strong + p.line2.rest));
});

test("#2982: a room song on stage carries the line row's Everyone tag on line 1, and says so in the name", () => {
	const room = { ...song('Valerie'), forRoom: true as const };
	const p = pill({ ...base, now: room });
	expect(p.forRoom).toBe(true);
	expect(p.line1).toBe(en.nowbar.line1('Theo', 'Valerie'));
	expect(p.aria).toContain(`Valerie (${en.line.menuForRoom})`);
	expect(pill(base).forRoom).toBe(false);
	// Not over You're next, nor once the song has failed.
	expect(pill({ ...base, now: room, me: next }).forRoom).toBe(false);
	expect(pill({ ...base, now: { ...room, state: 'failed' } }).forRoom).toBe(false);
});

describe('the right side and the edge', () => {
	test('Clap while a song plays, never while Offline, TV reconnecting or your own song (End, #5495)', () => {
		expect(pill(base).action).toBe('clap');
		expect(pill({ ...base, paused: true }).action).toBe('clap');
		expect(pill({ ...base, connection: 'reconnecting' }).action).toBeNull();
		expect(pill({ ...base, tv: 'reconnecting' }).action).toBeNull();
		expect(pill({ ...base, me: singing }).action).toBe('end');
		expect(pill({ ...base, now: null }).action).toBeNull();
	});
	test('no Clap while the song waits in its intro, which the server refuses (G-27 §4, #5133)', () => {
		expect(pill({ ...base, now: { ...song('Mr Brightside'), state: 'intro' } }).action).toBeNull();
	});
	test("You're next shows Get ready and the pink edge; Offline the warn edge, and Get ready stays", () => {
		expect(pill({ ...base, me: next })).toMatchObject({
			line1: en.nowbar.youreNext,
			action: 'ready',
			tone: 'next',
			signLine1: true,
			aria: en.nowbar.pillAriaNext(en.nowbar.afterSong('Theo'))
		});
		// #5348: it only opens /turn, which the phone has offline.
		expect(pill({ ...base, me: next, connection: 'reconnecting' })).toMatchObject({
			line1: en.nowbar.line1('Theo', 'Mr Brightside'),
			action: 'ready',
			tone: 'offline',
			signLine1: false
		});
		expect(pill({ ...base, me: next, tv: 'reconnecting' }).action).toBeNull();
		// Nobody on: no song to follow, so line 1 says so and line 2 is You're next, not pink.
		expect(pill({ ...base, me: next, now: null })).toMatchObject({
			line1: en.nowbar.nobody,
			signLine1: false,
			action: null
		});
	});
	test("on /turn, where Get ready goes, You're next keeps Clap (and the pink edge)", () => {
		expect(pill({ ...base, me: next, getReady: false })).toMatchObject({ action: 'clap', tone: 'next' });
		expect(pill({ ...base, me: next, getReady: false, now: null }).action).toBeNull();
	});
	test("R5-26: over Waiting or On deck, which say your place, line 2 drops it, and You're next isn't loud", () => {
		const onTurn = { started: true, toFix: 0, onTurn: true };
		expect(l2({ room: onTurn, me: third })).toBe('');
		expect(pill({ ...base, room: onTurn, me: next, getReady: false })).toMatchObject({
			line1: en.nowbar.line1('Theo', 'Mr Brightside'),
			tone: null,
			signLine1: false,
			action: 'clap'
		});
		expect(l2({ room: onTurn, me: third, connection: 'reconnecting' })).toBe('');
		// Out of the line, and your own song, keep their line 2.
		expect(l2({ room: onTurn, me: { kind: 'out' } })).toBe(en.nowbar.outKept);
		expect(l2({ room: onTurn, me: singing })).toBe(en.nowbar.singingSong('Mr Brightside', '2:14'));
	});
	test('#5771: the deck entry showing the song card (On deck has no turn) keeps your place on line 2', () => {
		const at = (o: Partial<Parameters<typeof overTurnOf>[0]>) =>
			overTurnOf({ onTurn: false, drawer: undefined, panelAt: null, deckTurn: null, ...o });
		// "Let someone go first": the drawer's deck entry now shows the song card, so the bar says where you are.
		const gaveWay = at({ drawer: 'deck' });
		expect(gaveWay).toBe(false);
		expect(l2({ room: { started: true, toFix: 0, onTurn: gaveWay }, me: third })).toBe(en.nowbar.you3rd(3, 10));
		expect(at({ panelAt: 'deck' })).toBe(false);
		// On deck itself, in the drawer or the wide panel, and /turn hold line 2 (R5-26).
		expect([at({ drawer: 'deck', deckTurn: 't1' }), at({ panelAt: 'deck', deckTurn: 't1' })]).toEqual([true, true]);
		expect([at({ onTurn: true }), at({ drawer: 'song', deckTurn: 't1' })]).toEqual([true, false]);
	});
	test('the accessible name carries both lines and opens the line when you are in it', () => {
		expect(pill({ ...base, me: third })).toMatchObject({
			aria: en.nowbar.pillAria('Theo', 'Mr Brightside', en.nowbar.you3rd(3, 10)),
			opens: 'line'
		});
		expect(pill({ ...base, now: null })).toMatchObject({
			aria: en.nowbar.pillAriaNobody(''),
			opens: 'song'
		});
	});
});

test('#5149: on /turn, where line 2 says nothing, the name has one join, never ". ."', () => {
	const p = pill({ ...base, me: next, room: { started: true, toFix: 0, onTurn: true } });
	expect(p.line2.strong + p.line2.rest).toBe('');
	expect(p.aria).not.toContain('. .');
	expect(p.aria).toEndWith('Mr Brightside. Open the line');
});

// #4513: the TV's sound is off: one row, no Clap and no Get ready; Offline and TV reconnecting still win, and before
// the party Sound check says it instead.
describe('TV sound is off (#4513)', () => {
	test('is the whole pill over a song, You are next or nobody singing', () => {
		for (const i of [{}, { me: next }, { now: null }] as Partial<PillInput>[]) {
			const p = pill({ ...base, ...i, tv: 'sound-off' });
			expect([p.line1, l2({ ...i, tv: 'sound-off' })]).toEqual([en.nowbar.tvSoundOff, en.nowbar.pressOk]);
			expect(p.soundOff).toBe(true);
			expect(p.action).toBeNull();
			expect(p.signLine1).toBe(false);
			expect(p.aria).toBe('TV sound is off. Press OK on the TV remote. Open the line');
		}
	});
	test('gives way to Offline, and waits for the party to start', () => {
		expect(pill({ ...base, tv: 'sound-off', connection: 'reconnecting' }).soundOff).toBe(false);
		const pre = pill({ ...base, tv: 'sound-off', room: { started: false, toFix: 1 } });
		expect([pre.soundOff, pre.line1]).toEqual([false, en.nowbar.preParty]);
	});
});
