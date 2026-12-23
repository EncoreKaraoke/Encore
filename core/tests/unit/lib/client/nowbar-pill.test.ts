import { describe, expect, test } from 'bun:test';
import type { MyStatus, NowView, PersonView } from '$lib/party/types';
import { en } from '$lib/copy/en';
import { SEP } from '$lib/copy/sep';
import { pill, type PillInput } from '$lib/client/nowbar/pill';
import { overTurnOf } from '$lib/client/nowbar/from-party';

// ENC-NGSH-002 (rules.md § Mini-player rule, NG-037): line 1 is the song playing now; line 2 its singer, then your
// status. Your song takes the bar over only while it plays or in the gap, and only then is it highlighted. Offline,
// the TV and the night not started yet still come first (G-18 §5, #4080, #4513).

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
const song = (title: string, singer = 'Theo', partner: PersonView | null = null): NowView => ({
	turnId: 't-1',
	singer: person(singer),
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
	return l.lead + l.status;
};
const n = en.nowbar;

// rules.md § Mini-player rule, Acceptance tests (AT-SH-03).
describe('NG-037 acceptance', () => {
	const zombie = song('Zombie', 'Priya');
	test('1, 2: Zombie plays and your Purple Rain is up after it: the bar keeps Zombie and Priya, not highlighted', () => {
		const p = pill({ ...base, now: zombie, me: next, meId: 'p-Me', mySong: 'Purple Rain' });
		expect([p.line1, p.line2.lead, p.mine]).toEqual(['Zombie', `Priya${SEP}`, false]);
		expect(p.line2.status).toBe(n.nextSong('Purple Rain'));
		expect(p.action).toBe('ready');
		// Up after this (no server source yet; the input exists for when it does): the time left, and no Get ready.
		const after = pill({ ...base, now: zombie, me: next, mySong: 'Purple Rain', upAfter: 12 });
		expect([after.line1, after.line2.status, after.mine]).toEqual(['Zombie', n.upAfter('0:12'), false]);
		expect(after.action).toBe('clap');
	});
	test('3: nothing plays and your turn is starting: your song, "You\'re up · starts in 8", highlighted', () => {
		const p = pill({
			...base,
			now: { ...song('Purple Rain', 'Me'), state: 'intro' },
			me: singing,
			meId: 'p-Me',
			startsInSec: 8
		});
		expect(p).toMatchObject({ line1: 'Purple Rain', mine: true, action: null });
		expect(p.line2).toEqual({ lead: '', status: n.upStarts(8) });
		// Before the countdown is known, it still says You're up.
		const early = pill({ ...base, now: { ...song('Purple Rain', 'Me'), state: 'intro' }, me: singing, meId: 'p-Me' });
		expect(early.line2.status).toBe(en.turn.up.label);
	});
	test('4: your song plays: your song, "You\'re singing", Pause, highlighted', () => {
		const p = pill({ ...base, now: song('Purple Rain', 'Me'), me: singing, meId: 'p-Me' });
		expect(p).toMatchObject({ line1: 'Purple Rain', mine: true, action: 'pause' });
		expect(p.line2).toEqual({ lead: '', status: n.singingLeft('2:14') });
		expect(p.aria).toBe(n.pillAria('Purple Rain', n.singingLeft('2:14'), n.openNow));
		// Paused: Play (the same button), and the title says so.
		expect(pill({ ...base, now: song('Purple Rain', 'Me'), me: singing, paused: true }).line1).toBe(
			`Purple Rain${SEP}Paused`
		);
	});
	test('5: your song ended and Toxic plays: Toxic, not highlighted, Lee · Nice one · your next place', () => {
		const me: MyStatus = { kind: 'in-line', place: 6 };
		const p = pill({ ...base, now: song('Toxic', 'Lee'), me, justSang: true, mySong: 'Jolene' });
		expect([p.line1, p.mine, p.action]).toEqual(['Toxic', false, 'clap']);
		expect(p.line2).toEqual({ lead: `Lee${SEP}`, status: n.niceOne('Jolene', 6) });
		expect(p.line2.status).toBe(`Nice one${SEP}Jolene is 6th`);
		// No next song in the line: just Nice one.
		expect(l2({ now: song('Toxic', 'Lee'), justSang: true })).toBe(`Lee${SEP}Nice one`);
	});
	test('6: your song couldn\'t play: over Dancing Queen it reads Dancing Queen; in the gap, "Couldn\'t play", highlighted', () => {
		// A next song that can't be made never played: the bar says what the line row says (D-11).
		const failedNext: MyStatus = { kind: 'next', place: 1, problem: 'failed' };
		const over = pill({ ...base, now: song('Dancing Queen', 'Maya'), me: failedNext, meId: 'p-Me' });
		expect([over.line1, over.mine, over.action]).toEqual(['Dancing Queen', false, 'clap']);
		expect(over.line2).toEqual({ lead: `Maya${SEP}`, status: n.cantMake });
		const gap = pill({
			...base,
			now: { ...song('Purple Rain', 'Me'), state: 'failed' },
			me: browsing,
			meId: 'p-Me'
		});
		expect([gap.line1, gap.mine, gap.action]).toEqual(['Purple Rain', true, null]);
		expect(gap.line2).toEqual({ lead: '', status: n.failedKept });
	});
	test('7, 8: tapping opens where you are: the line when you are in it, else the song', () => {
		expect(pill({ ...base, now: zombie, me: next }).opens).toBe('line');
		expect(pill({ ...base, me: third }).opens).toBe('line');
		expect(pill({ ...base, me: singing }).opens).toBe('song');
		expect(pill(base).opens).toBe('song');
	});
	test('AT-SH-04: your long-titled song that failed on stage keeps "Couldn\'t play · spot kept" whole (NG-056)', () => {
		const long = {
			...song('A Song Title So Long It Cannot Fit On A 360 Pixel Phone Screen', 'Me'),
			state: 'failed' as const
		};
		const p = pill({ ...base, now: long, me: browsing, meId: 'p-Me' });
		expect(p.line1).toBe(long.song.title);
		// The status is its own field, never cut; the markup clamps line 1 and the singer only (see the gallery).
		expect(p.line2).toEqual({ lead: '', status: n.failedKept });
	});
});

describe('line 1', () => {
	test("names the song by its title, never its id (an untagged file's title is its file name, server-side)", () => {
		const now = song('Valerie');
		now.song.id = 'media-7f3a9c';
		const p = pill({ ...base, now });
		expect(p.line1).toBe('Valerie');
		expect(p.line1 + p.aria).not.toContain('media-7f3a9c');
	});
	test('reads the title, " · Paused" while paused; line 2 leads with the singer or both duet names', () => {
		expect(pill(base).line1).toBe('Mr Brightside');
		expect(pill({ ...base, paused: true }).line1).toBe(`Mr Brightside${SEP}Paused`);
		const duet = pill({ ...base, now: song('Shallow', 'Theo', person('Priya')) });
		expect([duet.line1, duet.line2.lead]).toEqual(['Shallow', `Theo + Priya${SEP}`]);
	});
	test('a duet partner sees the song as theirs, with Pause; the caller wires it for the owner only (DL-OWN-11)', () => {
		const duet = { ...base, now: song('Shallow', 'Theo', person('Priya')), me: singing };
		expect(pill({ ...duet, meId: 'p-Priya' })).toMatchObject({ mine: true, action: 'pause' });
		// Pause doesn't queue: offline there is none. TV reconnecting keeps it.
		expect(pill({ ...base, me: singing, connection: 'reconnecting' }).action).toBeNull();
		expect(pill({ ...base, me: singing, tv: 'reconnecting' }).action).toBe('pause');
	});
	test('keeps the last known song while offline and only "Nobody\'s singing" replaces it', () => {
		expect(pill({ ...base, connection: 'reconnecting', paused: true }).line1).toBe(`Mr Brightside${SEP}Paused`);
		expect(pill({ ...base, now: null }).line1).toBe(n.nobody);
		// G-18 §5: before the party, whoever is in the line.
		const pre = pill({ ...base, now: null, me: third, room: { started: false, toFix: 2 } });
		expect([pre.line1, pre.action, pre.mine]).toEqual([n.preParty, null, false]);
	});
});

describe('line 2 precedence: each overlapping pair shows the higher one', () => {
	const cases: [string, Partial<PillInput>, string][] = [
		[
			'Offline over TV reconnecting',
			{ connection: 'reconnecting', tv: 'reconnecting', me: third },
			`Theo${SEP}You're still 3rd`
		],
		['Offline over Singing', { connection: 'reconnecting', me: singing }, ''],
		['TV reconnecting over Singing', { tv: 'reconnecting', me: singing }, n.tvReconnecting],
		["TV reconnecting over You're next", { tv: 'reconnecting', me: next }, n.tvReconnecting],
		["Singing over You're next", { me: { ...singing, place: 1 } }, n.singingLeft('2:14')],
		["You're next with your song", { me: next, mySong: 'Purple Rain' }, `Theo${SEP}${n.nextSong('Purple Rain')}`],
		["You're next with nobody on", { me: next, now: null }, n.nextSong('')],
		["Can't make over You're next (D-11)", { me: { ...next, problem: 'failed' } }, `Theo${SEP}${n.cantMake}`],
		["Held over You're next (D-12)", { me: { ...next, problem: 'held' } }, `Theo${SEP}${n.held}`],
		['TV reconnecting over a held song', { tv: 'reconnecting', me: { ...next, problem: 'held' } }, n.tvReconnecting],
		['In line over Browsing', { me: third }, `Theo${SEP}${n.inLine(3, 2)}`],
		['Nice one over In line', { me: third, justSang: true, mySong: 'Jolene' }, `Theo${SEP}${n.niceOne('Jolene', 3)}`],
		['Browsing while a song plays', {}, `Theo${SEP}${n.notInLine}`],
		['Out of the line', { me: { kind: 'out' } }, `Theo${SEP}${n.outKept}`],
		// #5195: Nobody's singing has no second line.
		['Nobody singing', { now: null }, ''],
		[
			'Pre-party setup over In line (G-18 §5)',
			{ now: null, room: { started: false, toFix: 2 }, me: third },
			n.setupToFix(2)
		],
		[
			'Offline over pre-party setup',
			{ connection: 'reconnecting', now: null, room: { started: false, toFix: 2 }, me: third },
			"You're still 3rd"
		],
		['Pre-party setup, nobody in the line', { now: null, room: { started: false, toFix: 2 } }, n.setupToFix(2)],
		['Pre-party ready', { now: null, room: { started: false, toFix: 0 } }, n.readyToStart]
	];
	test.each(cases)('%s', (_, input, want) => expect(l2(input)).toBe(want));

	test("a next song that can't be made has no Get ready and isn't highlighted: Clap, as the frame's", () => {
		for (const problem of ['failed', 'held'] as const) {
			const p = pill({ ...base, me: { ...next, problem } });
			expect([p.action, p.tone, p.mine]).toEqual(['clap', null, false]);
			expect(p.opens).toBe('line');
		}
	});
	// #4080: the banner says Reconnecting and Connected; the bar doesn't repeat them, though its name still does.
	test('offline keeps the place only when you are in the line', () => {
		expect(pill({ ...base, connection: 'reconnecting' }).line2.status).toBe('');
		expect(pill({ ...base, connection: 'reconnecting', me: next }).line2.status).toBe(en.state.conn.pillPlace(1));
		expect(pill({ ...base, now: null, connection: 'reconnecting', me: next }).aria).toBe(
			n.pillAria(n.nobody, `${en.state.conn.chip}${SEP}${en.state.conn.pillPlace(1)}`, n.openNow)
		);
	});
	test('the 2 s after a reconnect reads as online', () => {
		expect(l2({ connection: 'back', me: third })).toBe(`Theo${SEP}${n.inLine(3, 2)}`);
	});
	test('nobody singing has no second line (#5195: the Add buttons say it)', () => {
		expect(pill({ ...base, now: null }).line2).toEqual({ lead: '', status: '' });
	});
});

test("G-18: someone else's failed song on stage is Nobody's singing, with no Clap and no singer (D-11)", () => {
	const p = pill({ ...base, now: { ...song('Valerie'), state: 'failed' } });
	expect([p.line1, p.action, p.singer, p.mine]).toEqual([n.nobody, null, '', false]);
});

test("#2982: a room song on stage carries the line row's Everyone tag on line 1, and says so in the name", () => {
	const room = { ...song('Valerie'), forRoom: true as const };
	const p = pill({ ...base, now: room });
	expect(p.forRoom).toBe(true);
	expect(p.line1).toBe('Valerie');
	expect(p.aria).toContain(`Valerie (${en.line.menuForRoom})`);
	expect(pill(base).forRoom).toBe(false);
	expect(pill({ ...base, now: { ...room, state: 'failed' } }).forRoom).toBe(false);
});

describe('the right side', () => {
	test('Clap while a song plays, never while Offline, TV reconnecting, or your own song (Pause)', () => {
		expect(pill(base).action).toBe('clap');
		expect(pill({ ...base, paused: true }).action).toBe('clap');
		expect(pill({ ...base, connection: 'reconnecting' }).action).toBeNull();
		expect(pill({ ...base, tv: 'reconnecting' }).action).toBeNull();
		expect(pill({ ...base, me: singing }).action).toBe('pause');
		expect(pill({ ...base, now: null }).action).toBeNull();
		expect(pill({ ...base, reactions: false }).action).toBeNull();
	});
	test('no Clap while the song waits in its intro, which the server refuses (G-27 §4, #5133)', () => {
		expect(pill({ ...base, now: { ...song('Mr Brightside'), state: 'intro' } }).action).toBeNull();
	});
	test("You're next shows Get ready over a song; Offline keeps it (#5348); TV reconnecting drops it", () => {
		expect(pill({ ...base, me: next }).action).toBe('ready');
		expect(pill({ ...base, me: next, connection: 'reconnecting' })).toMatchObject({ action: 'ready', tone: 'offline' });
		expect(pill({ ...base, me: next, tv: 'reconnecting' }).action).toBeNull();
		expect(pill({ ...base, me: next, now: null }).action).toBeNull();
	});
	test("on /turn, where Get ready goes, You're next keeps Clap", () => {
		expect(pill({ ...base, me: next, getReady: false }).action).toBe('clap');
		expect(pill({ ...base, me: next, getReady: false, now: null }).action).toBeNull();
	});
	test("R5-26: over Waiting or On deck, which say your place, line 2's status drops it", () => {
		const onTurn = { started: true, toFix: 0, onTurn: true };
		expect(pill({ ...base, room: onTurn, me: third }).line2.status).toBe('');
		expect(pill({ ...base, room: onTurn, me: third, connection: 'reconnecting' }).line2.status).toBe('');
		// Out of the line, and your own song, keep theirs.
		expect(pill({ ...base, room: onTurn, me: { kind: 'out' } }).line2.status).toBe(n.outKept);
		expect(pill({ ...base, room: onTurn, me: singing }).line2.status).toBe(n.singingLeft('2:14'));
	});
	test('#5771: the deck entry showing the song card (On deck has no turn) keeps your place on line 2', () => {
		const at = (o: Partial<Parameters<typeof overTurnOf>[0]>) =>
			overTurnOf({ onTurn: false, drawer: undefined, panelAt: null, deckTurn: null, ...o });
		const gaveWay = at({ drawer: 'deck' });
		expect(gaveWay).toBe(false);
		expect(pill({ ...base, room: { started: true, toFix: 0, onTurn: gaveWay }, me: third }).line2.status).toBe(
			n.inLine(3, 2)
		);
		expect(at({ panelAt: 'deck' })).toBe(false);
		expect([at({ drawer: 'deck', deckTurn: 't1' }), at({ panelAt: 'deck', deckTurn: 't1' })]).toEqual([true, true]);
		expect([at({ onTurn: true }), at({ drawer: 'song', deckTurn: 't1' })]).toEqual([true, false]);
	});
	test('the accessible name carries both lines and where it opens: Now, whatever plays (NG-037)', () => {
		expect(pill({ ...base, me: third }).aria).toBe(
			n.pillAria('Mr Brightside', `Theo${SEP}${n.inLine(3, 2)}`, n.openNow)
		);
		expect(pill({ ...base, now: null }).aria).toBe(n.pillAria(n.nobody, '', n.openNow));
		expect(pill({ ...base, me: singing }).aria).toMatch(/\. Open Now$/);
	});
});

test('#5149: on /turn, where line 2 says nothing, the name has one join, never ". ."', () => {
	const p = pill({ ...base, me: next, room: { started: true, toFix: 0, onTurn: true } });
	expect(p.line2.status).toBe('');
	expect(p.aria).not.toContain('. .');
});

// #4513: the TV's sound is off: one row, no Clap and no Get ready; Offline still wins, and before the party Sound
// check says it instead.
describe('TV sound is off (#4513)', () => {
	test('is the whole pill over a song, You are next or nobody singing', () => {
		for (const i of [{}, { me: next }, { now: null }] as Partial<PillInput>[]) {
			const p = pill({ ...base, ...i, tv: 'sound-off' });
			expect([p.line1, l2({ ...i, tv: 'sound-off' })]).toEqual([n.tvSoundOff, n.pressOk]);
			expect([p.soundOff, p.action, p.mine]).toEqual([true, null, false]);
			expect(p.aria).toBe('TV sound is off. Press OK on the TV remote. Open Now');
		}
	});
	test('gives way to Offline, and waits for the party to start', () => {
		expect(pill({ ...base, tv: 'sound-off', connection: 'reconnecting' }).soundOff).toBe(false);
		const pre = pill({ ...base, tv: 'sound-off', room: { started: false, toFix: 1 } });
		expect([pre.soundOff, pre.line1]).toEqual([false, n.preParty]);
	});
});
