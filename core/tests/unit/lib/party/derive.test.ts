import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { Now, RecapSong, RecapTotals, Song, Turn } from '$lib/party/types';
import { cap, etaOf, etasOf, myTonightOf, nextUpOf, parts, recapOf, state, type SungEntry } from '$lib/party/derive';
import { at } from '$test';

// ENC-ST-001 (AR-07, AR-12, QA-15): every derivation equals the prototype's value at every party.js moment.
// The oracle is party.js itself (tests/fixtures/party/source) and the FND-004 fixtures made from it.

const DIR = at('tests/fixtures/party');
const PARTY = readFileSync(join(DIR, 'source', 'party.js'), 'utf8');
const MOMENTS = [
	'doors',
	'arrive',
	'theo',
	'jo',
	'duet',
	'late',
	'finale',
	'packed',
	'crowd3',
	'crowd8',
	'crowd13',
	'crowd20'
];

interface Entry {
	who: string;
	song: string;
	with?: string;
	cheers?: number;
}
interface Party {
	songs: Record<string, { ready: Song['state'] }>;
	night: string[];
	failures: { moment: string; song: string }[];
	at(id: string): { now: Entry | null; line: Entry[]; sung: Entry[]; here: string[] };
	state(songId: string, momentId: string): Song['state'];
	parts(e: Entry): string[];
	recap(id: string, extra?: Entry): { songs: number; firsts: string[] } & Record<string, unknown>;
}
interface SungFixture {
	turnId: string;
	singer: { singerId: string };
	partner: { singerId: string } | null;
	songId: string;
	song: RecapSong;
	cheers: number;
}
interface Fixture {
	snapshot: {
		people: { here: boolean }[];
		turns: Turn[];
		now: Now | null;
		songs: Song[];
		recap: RecapTotals;
	};
	sung: SungFixture[];
}

const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x));
function load(moment: string, src = PARTY, extra: Record<string, unknown> = {}): Party {
	const sandbox = { window: {} as { ENC_PARTY?: Party }, location: { search: `?at=${moment}` }, ...extra };
	runInNewContext(src, sandbox);
	return sandbox.window.ENC_PARTY!;
}
const fixture = (moment: string): Fixture => JSON.parse(readFileSync(join(DIR, `${moment}.json`), 'utf8'));
const ref = (singerId: string) => ({ singerId });
const asTurn = (e: Entry) => ({ singer: ref(e.who), partner: e.with ? ref(e.with) : null });
const here = (f: Fixture) => f.snapshot.people.filter((p) => p.here).length;

// party.js:279: Sam and Ruth are on their first night.
const firstsOf = (ids: string[]) => ['sam', 'ruth'].filter((id) => ids.includes(id));

function failedTonight(P: Party, moment: string): Set<string> {
	const k = P.night.indexOf(moment);
	return new Set(k < 0 ? [] : P.failures.filter((f) => P.night.indexOf(f.moment) < k).map((f) => f.song));
}

describe('cap (cheers counted in people)', () => {
	const capLine = 'function cap(e, here) {';
	const recorded = PARTY.replace(
		capLine,
		`function cap(e, here) { var r = cap0(e, here); CALLS.push([JSON.parse(JSON.stringify(e)), here.length, r]); return r; }\nfunction cap0(e, here) {`
	);

	test('party.js has the cap this test records', () => {
		expect(PARTY.split(capLine)).toHaveLength(2);
	});

	test.each(MOMENTS)('%s: equals party.js on every sung entry it caps', (moment) => {
		const CALLS: [Entry, number, number][] = [];
		load(moment, recorded, { CALLS });
		expect(CALLS.length).toBeGreaterThan(0);
		for (const [e, n, want] of plain(CALLS)) expect(cap({ ...asTurn(e), cheers: e.cheers }, n)).toBe(want);
	});

	test('never more than the people here minus the singers, never below 0', () => {
		expect(cap({ cheers: 9, partner: null }, 8)).toBe(7);
		expect(cap({ cheers: 9, partner: ref('mina') }, 8)).toBe(6);
		expect(cap({ cheers: 3, partner: ref('mina') }, 1)).toBe(0);
		expect(cap({}, 8)).toBe(0);
	});
});

describe('recapOf', () => {
	test.each(MOMENTS)("%s: equals the fixture's recap", (moment) => {
		const f = fixture(moment);
		expect(recapOf(f.sung, here(f), firstsOf)).toEqual(f.snapshot.recap);
	});

	test('the finale with its own song added: the same totals as party.js recap()', () => {
		const P = load('finale');
		const f = fixture('finale');
		const song = { id: 'valerie', title: 'Valerie', artist: 'Amy Winehouse', signColour: 'orange' as const };
		const valerie = {
			turnId: 'turn-sam-valerie',
			singer: ref('sam'),
			partner: null,
			songId: 'valerie',
			song,
			cheers: 7
		};
		const ours = recapOf([...f.sung, valerie], here(f), firstsOf);
		const theirs = plain(P.recap('finale', { who: 'sam', song: 'valerie', cheers: 7 }));
		// ENC-API-055 acceptance: 10 songs, 7 singers, 56 cheers, 8 people.
		expect(ours).toMatchObject({ songs: 10, singers: 7, cheers: 56, people: 8, privateCount: 0 });
		expect(ours.songs).toBe(theirs.songs);
		expect([ours.singers, ours.people, ours.cheers]).toEqual([
			theirs.singers as number,
			theirs.people as number,
			theirs.cheers as number
		]);
		expect(ours.firsts).toEqual(theirs.firsts.map(ref));
		expect(ours.firsts).toEqual([ref('sam'), ref('ruth')]);
	});

	test('nothing sung: zeros, no loudest song', () => {
		expect(recapOf([], 1, firstsOf)).toEqual({
			songs: 0,
			singers: 0,
			people: 1,
			cheers: 0,
			loud: null,
			duets: [],
			firsts: [],
			privateCount: 0
		});
	});

	// ENC-API-055 (OD-12, OPEN-Q10): at the finale, Theo (the loudest so far) and Mina (in the duet) opt out.
	test('opted-out people are counted and never named: loud drops to the loudest song naming neither', () => {
		const f = fixture('finale');
		const hidden = new Set(['theo', 'mina']);
		const r = recapOf(f.sung, here(f), firstsOf, hidden);
		const open = recapOf(f.sung, here(f), firstsOf);
		expect([r.songs, r.singers, r.people, r.cheers]).toEqual([open.songs, open.singers, open.people, open.cheers]);
		expect(r.privateCount).toBe(2);
		expect(open.loud?.singer).toEqual(ref('theo'));
		// The next loudest are Mina's take-on-me and Ruth's jolene at 6; the first of them names Mina, so Ruth's.
		expect(r.loud).toMatchObject({ songId: 'jolene', singer: ref('ruth'), cheers: 6 });
		expect(r.duets).toEqual([]);
		const sent = JSON.stringify(r);
		for (const id of hidden) expect(sent).not.toContain(id);
	});

	test('#5276: songs nobody cheered have no loudest; the first cheered one is', () => {
		const sung = fixture('finale').sung.slice(0, 3);
		const quiet = sung.map((e) => ({ ...e, cheers: 0 }));
		expect(recapOf(quiet, 3, firstsOf).loud).toBeNull();
		const one = quiet.map((e, i) => (i === 2 ? { ...e, cheers: 1 } : e));
		expect(recapOf(one, 3, firstsOf).loud).toMatchObject({ turnId: sung[2]!.turnId, cheers: 1 });
		// A tie goes to the first song.
		const tie = quiet.map((e, i) => (i > 0 ? { ...e, cheers: 4 } : e));
		expect(recapOf(tie, 3, firstsOf).loud).toMatchObject({ turnId: sung[1]!.turnId, cheers: 4 });
	});

	test('a hidden person is never a first; with nobody else to name, loud is null', () => {
		const solo: SungEntry = { ...fixture('finale').sung[4]!, partner: null };
		expect(solo.singer).toEqual(ref('ruth'));
		const r = recapOf([solo], 3, firstsOf, new Set(['ruth']));
		expect(r).toMatchObject({ songs: 1, singers: 1, loud: null, duets: [], firsts: [], privateCount: 1 });
		expect(recapOf([solo], 3, firstsOf).firsts).toEqual([ref('ruth')]);
	});
});

describe('myTonightOf (MeView.tonight)', () => {
	const f = fixture('finale');

	test('your songs and duets, newest first, each with its song inline and the other singer as partner', () => {
		expect(myTonightOf(f.sung, 'mina')).toEqual([
			{ songId: 'shallow', song: f.sung[7]!.song, cheers: 6, partner: ref('priya') },
			{ songId: 'take-on-me', song: f.sung[2]!.song, cheers: 6 }
		]);
		expect(myTonightOf(f.sung, 'sam')).toEqual([]);
	});

	test('yours only: an opted-out singer still sees their own songs; an opted-out partner is left off', () => {
		expect(myTonightOf(f.sung, 'mina', new Set(['mina'])).map((m) => m.songId)).toEqual(['shallow', 'take-on-me']);
		expect(myTonightOf(f.sung, 'priya', new Set(['mina']))[0]).toEqual({
			songId: 'shallow',
			song: f.sung[7]!.song,
			cheers: 6
		});
	});
});

describe('parts (who sings each lyric line)', () => {
	test.each(MOMENTS)('%s: every duet equals party.js parts()', (moment) => {
		const P = load(moment);
		const m = plain(P.at(moment));
		const duets = [m.now, ...m.line, ...m.sung].filter((e): e is Entry => !!e?.with);
		for (const e of duets) expect(parts(asTurn(e))).toEqual(plain(P.parts(e)));
	});

	test('a solo is the singer on every line; lyric parts override the default pattern', () => {
		expect(parts(asTurn({ who: 'theo', song: 'x' }))).toEqual(Array(8).fill('theo'));
		expect(parts(asTurn({ who: 'priya', with: 'mina', song: 'x' }), ['b', 'both'])).toEqual(['mina', 'both']);
	});
});

describe('state (a song at a moment)', () => {
	test.each(MOMENTS)("%s: every song equals party.js state() and the fixture's song state", (moment) => {
		const P = load(moment);
		const failed = failedTonight(P, moment);
		for (const [id, s] of Object.entries(P.songs))
			expect(state({ id, state: s.ready }, failed)).toBe(P.state(id, moment));
		for (const song of fixture(moment).snapshot.songs)
			expect(state({ id: song.id, state: P.songs[song.id]!.ready }, failed)).toBe(song.state);
	});

	test("Kai's song that failed after the duet is cant for the rest of the night", () => {
		const P = load('late');
		expect(P.songs['livin-prayer']!.ready).toBe('prep');
		expect(state({ id: 'livin-prayer', state: 'prep' }, failedTonight(P, 'late'))).toBe('cant');
		expect(state({ id: 'livin-prayer', state: 'prep' }, failedTonight(P, 'duet'))).toBe('prep');
	});
});

const line = (f: Fixture) => ({
	lineOrder: f.snapshot.turns.map((t) => t.id),
	turns: new Map(f.snapshot.turns.map((t) => [t.id, t])),
	songs: new Map(f.snapshot.songs.map((s) => [s.id, s])),
	now: f.snapshot.now
});

// NEXT and ETA below are what `bun scripts/derive-tables-from-prototypes.mjs` (run from core/) prints; rerun it
// after a re-pin of tests/parity/design and paste its output in.
let printed: { next: Record<string, string | null>; eta: Record<string, number[]> } | undefined;
function prototypeTables() {
	if (printed) return printed;
	const run = spawnSync(process.execPath, [at('scripts/derive-tables-from-prototypes.mjs')], { encoding: 'utf8' });
	expect(run.status, run.stderr).toBe(0);
	return (printed = JSON.parse(run.stdout));
}

describe('nextUpOf (R4C-19)', () => {
	// The TV prototype's nextOne() (prototypes/app/tv/tv.js:356) at each moment.
	const NEXT: Record<string, string | null> = {
		doors: null,
		arrive: 'turn-jo-dancing-queen',
		theo: 'turn-jo-dancing-queen',
		jo: 'turn-priya-shallow',
		duet: 'turn-sam-valerie',
		late: 'turn-sam-valerie',
		finale: null,
		packed: 'turn-bart-everybody-rule',
		crowd3: 'turn-bart-anything-love',
		crowd8: 'turn-bart-anything-love',
		crowd13: 'turn-bart-anything-love',
		crowd20: 'turn-bart-anything-love'
	};

	test('the table is what the pinned tv.js nextOne() gives', () => {
		expect(NEXT).toEqual(prototypeTables().next);
	});

	test.each(MOMENTS)('%s: names the turn the TV prototype names', (moment) => {
		const { lineOrder, turns, now } = line(fixture(moment));
		const want = NEXT[moment];
		expect(nextUpOf(lineOrder, turns, now)).toEqual(want ? { turnId: want, again: false } : null);
	});

	const t = (id: string, who: string, song: string, wth?: string) =>
		[id, { singer: ref(who), partner: wth ? ref(wth) : null, songId: song }] as const;
	const stage = { turnId: 'now', singer: ref('priya'), partner: ref('mina'), songId: 'shallow' };

	test('names the first waiting turn, the one the server plays next, never the turn on stage (#4498)', () => {
		const turns = new Map([t('now', 'priya', 'shallow', 'mina'), t('c', 'theo', 'africa'), t('a', 'jo', 'shallow')]);
		expect(nextUpOf(['now', 'c', 'a'], turns, stage)).toEqual({ turnId: 'c', again: false });
	});

	test('the song on stage first in line is named, as again, not the turn behind it (#4493, #4498)', () => {
		// [Jo · Sweet Caroline, Mina · Zombie] while Sweet Caroline is on stage: the server plays Jo, so Jo is named.
		const caroline = { turnId: 'now', singer: ref('theo'), partner: null, songId: 'caroline' };
		const turns = new Map([t('jo', 'jo', 'caroline'), t('mina', 'mina', 'zombie')]);
		expect(nextUpOf(['jo', 'mina'], turns, caroline)).toEqual({ turnId: 'jo', again: true });
		expect(nextUpOf(['mina', 'jo'], turns, caroline)).toEqual({ turnId: 'mina', again: false });
	});

	test('a singer or partner on stage first in line is named as again', () => {
		const turns = new Map([t('a', 'mina', 'zombie'), t('b', 'kai', 'torn', 'priya'), t('c', 'theo', 'africa')]);
		expect(nextUpOf(['a', 'c'], turns, stage)).toEqual({ turnId: 'a', again: true });
		expect(nextUpOf(['b', 'c'], turns, stage)).toEqual({ turnId: 'b', again: true });
		expect(nextUpOf([], turns, stage)).toBeNull();
	});

	test('never names a picking turn, so no screen crowns a turn the TV will pass over', () => {
		// The server's rotation holds a failed song's turn as `picking` (play-failed.test.ts); the screens must agree.
		const turns = new Map([
			['theo', { singer: ref('theo'), partner: null, songId: 'africa', status: 'picking' as const }],
			['maya2', { singer: ref('maya'), partner: null, songId: 'zombie' }]
		]);
		expect(nextUpOf(['theo', 'maya2'], turns, null)).toEqual({ turnId: 'maya2', again: false });
		// #4305: the TV alone names it, as "Picking another song" (T-02 §5); it keeps its place in the line.
		expect(nextUpOf(['theo', 'maya2'], turns, null, { picking: true })).toEqual({ turnId: 'theo', again: false });
	});
});

describe('etaOf', () => {
	// The phone prototype's etaMin(idx) (prototypes/app/client/app.js:88) at each moment, for idx 0..line length.
	// Its song on stage has 102 s left (client/data.js:63), 120 s when it is Sam's own; no intro time.
	const ETA: Record<string, number[]> = {
		doors: [1],
		arrive: [2, 6, 10],
		theo: [2, 6, 10, 14, 18],
		jo: [2, 6, 10, 14],
		duet: [2, 6, 10],
		late: [1, 4],
		finale: [2],
		packed: [2, 6, 10, 14, 18, 22, 26, 31, 34, 39, 44, 48, 54, 57],
		crowd3: [2, 10, 14],
		crowd8: [2, 10, 13, 18, 21, 25, 30],
		crowd13: [2, 10, 13, 18, 21, 25, 29, 34, 38, 42],
		crowd20: [2, 10, 13, 18, 21, 25, 29, 33, 37, 41, 45, 50, 54]
	};

	test('the table is what the pinned app.js etaMin() gives', () => {
		expect(ETA).toEqual(prototypeTables().eta);
	});

	test.each(MOMENTS)('%s: every place in the line, and a new song after it, equals the prototype', (moment) => {
		const l = line(fixture(moment));
		const left = !l.now ? 0 : l.now.singer.singerId === 'sam' ? 120 : 102;
		const now = l.now && { ...l.now, positionSec: l.now.durationSec - left };
		const got = ETA[moment]!.map((_, ahead) => etaOf({ ...l, now }, ahead));
		expect(got).toEqual(ETA[moment]!);
	});

	test('adds each song ahead, and no fixed intro (#5260)', () => {
		const l = line(fixture('theo'));
		const now = { ...l.now!, positionSec: l.now!.durationSec };
		expect(etaOf({ ...l, now }, 2)).toBe(Math.ceil((231 + 216) / 60));
	});

	test('etasOf gives etaOf for every place, on 500 random lines (#4244)', () => {
		let seed = 4244;
		const rand = () => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
		for (let run = 0; run < 500; run++) {
			const n = Math.floor(rand() * 80);
			const lineOrder = Array.from({ length: n }, (_, i) => `t${i}`);
			// Fractional lengths, a turn whose song isn't in the catalogue, and a playhead past its song's end.
			const songs = new Map(lineOrder.map((id) => [`s-${id}`, { durationSec: 60 + rand() * 300 }]));
			const turns = new Map(lineOrder.map((id) => [id, { songId: rand() < 0.1 ? 'gone' : `s-${id}` }]));
			const now = rand() < 0.2 ? null : { durationSec: rand() * 300, positionSec: rand() * 320 };
			const line = { lineOrder, turns, songs, now };
			expect(etasOf(line)).toEqual(lineOrder.map((_, i) => etaOf(line, i)));
		}
	});
});

describe('imports (AR-06)', () => {
	const specifiersOf = (file: string) =>
		[...readFileSync(at(file), 'utf8').matchAll(/\bfrom\s+'([^']+)'|\bimport\s*\(\s*'([^']+)'/g)].map(
			(m) => m[1] ?? m[2]
		);
	test('derive.ts imports nothing from components or Svelte, only the party view types and the playhead', () => {
		expect(specifiersOf('src/lib/party/derive.ts')).toEqual(['./types', '../playhead']);
		// The playhead (#3810) is the one rule phones and TV share, and imports nothing itself.
		expect(specifiersOf('src/lib/playhead.ts')).toEqual([]);
	});
});
