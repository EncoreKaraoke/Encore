// The TV screens' fixture states (T-01 to T-12, #2587): the room or the TV facts that make each, and the lyric doc the
// door serves the fixture turn (fixtureLyricDoc). buildFixture (fixtures.ts) applies them after the phone's states.
import type { LyricDoc, Person, Phase } from '$lib/contract';
import type { SungEntry } from '$lib/party/derive';
import { TV_TIMINGS } from '$lib/server/tv/tv-snapshot';
import { gapsOf, SKIP_GAP_SEC, SKIP_LEAD_SEC, spansOf } from '$lib/lyric-gaps';
import type { Moment, STATES } from './fixture-registry';
import { addWarning, reactionBursts, setHost, setPeople, surpriseFor } from './fixture-people';
import type { FixtureRoom, FixtureSnapshot, FixtureSong } from './fixtures';

/** party.js's invented lyric lines (not from any song), the prototype's T-04 lyrics. */
const LYRICS = [
	'Every light in the room is on you now',
	'Hold the note and let the whole room in',
	'Sing it loud, the sofa knows the words',
	'One more chorus, then you take a bow',
	'Turn it up, the neighbours want this too',
	'Here comes the big bit, breathe in deep',
	'Every voice is singing back to you',
	'Last line, land it, and the room goes up'
];
/** Each fixture line is sung over this long, with this gap before the next. */
const LINE_MS = 4_000;
const GAP_MS = 500;
/** T-04 AT-21 (01 fixture spec): a line-timed doc's Latin line (40 characters) and its CJK line (19). */
const LINE_TIMED = ['We sang it loud under the paper lanterns', '夜空に光る星たちと、今夜も一緒に歌おう'];
/** 16 s, not 4: at 4 s the Latin line's first row is sung 0.46 s after 40 %, before the TV has loaded to show it. */
const LINE_TIMED_MS = 16_000;
/** Where the line-timed doc's third Latin line, or the CJK line after it, starts (the fifth or sixth line). */
const lineTimedStartMs = (cjk: boolean, firstLineSec?: number | null): number =>
	(firstLineSec ?? 0) * 1000 + (cjk ? 5 : 4) * (LINE_TIMED_MS + GAP_MS);

/** #5676: the breaks doc leaves out the lines starting in these windows (ms from the first line), a 27.5 s solo and a
 *  9.5 s break, and ends 32 s or more before the song does, its outro. */
const BREAKS = { skipMs: [60_000, 90_000, 120_000, 129_000], outroSec: 32 } as const;

const BREAK_STATES: ReadonlySet<string> = new Set(['T-04/break', 'T-04/break-short', 'T-04/outro', 'T-04/skipped']);

/** Where a break state's playhead sits in the breaks doc; null leaves it (an outro state already in the outro). */
function breakAt(now: Parameters<typeof fixtureLyricDoc>[0] & { positionSec: number }, name: string): number | null {
	const lines = spansOf(fixtureLyricDoc(now, false, true));
	const gaps = gapsOf(lines, now.durationSec);
	const solo = gaps.find((g) => g.to - g.from >= SKIP_GAP_SEC && g.next > 0 && g.next < lines.length);
	if (name === 'T-04/break') return solo ? solo.to - 24 : null;
	if (name === 'T-04/skipped') return solo ? solo.to - SKIP_LEAD_SEC : null;
	if (name === 'T-04/break-short') return gaps.find((g) => g.to - g.from < SKIP_GAP_SEC)?.from ?? null;
	const end = now.durationSec - BREAKS.outroSec;
	return now.positionSec < end ? end : null;
}

/** #6251: which of the door's docs the fixture turn has, 1 the plain one, as its `version`. The turn's `lyricsUrl`
 *  names it (`?v=`), as a real turn's names its own doc, so a phone that read one doc reads the next on a load. */
export const fixtureLyricVersion = (lineTimed?: boolean, breaks?: boolean): number => (breaks ? 3 : lineTimed ? 2 : 1);

/** T-04: the fixture turn's `LyricDoc` (D-47), the prototype's lines over the whole song, one every 4.5 s, each
 *  word an even share of its line; a duet's lines take party.js's parts in order (R4C-02). */
export function fixtureLyricDoc(
	now: {
		songId: string;
		durationSec: number;
		partner: unknown;
		firstLineSec?: number | null;
	},
	lineTimed?: boolean,
	breaks?: boolean
): LyricDoc {
	const parts = ['a', 'b', 'both'] as const;
	const lines: LyricDoc['lines'] = [];
	// A lead-in fixture's words start at its first sung line (DL-OWN-22).
	const from = (now.firstLineSec ?? 0) * 1000;
	// T-04 AT-21: a line-timed doc (no word times), its Latin and CJK lines in turn.
	const span = lineTimed ? LINE_TIMED_MS : LINE_MS;
	const endMs = (now.durationSec - (breaks ? BREAKS.outroSec : 0)) * 1000;
	const [a, b, c, d] = BREAKS.skipMs;
	const left = (ms: number) => breaks && ((ms >= a && ms < b) || (ms >= c && ms < d));
	for (let i = 0, at = from; at + span <= endMs; i++, at += span + GAP_MS) {
		if (left(at - from)) continue;
		const text = lineTimed ? LINE_TIMED[i % 2]! : LYRICS[i % LYRICS.length]!;
		const words = text.split(' ');
		const step = span / words.length;
		lines.push({
			startMs: at,
			endMs: at + span,
			text,
			words: lineTimed
				? []
				: words.map((w, k) => ({ startMs: at + k * step, endMs: at + (k + 1) * step - 50, text: w })),
			part: now.partner ? parts[i % parts.length]! : null
		});
	}
	return { songId: now.songId, version: fixtureLyricVersion(lineTimed, breaks), lines };
}

/** T-05's song is party.js's failing one (tv.js `failE()`, `failures[0]`: Kai's Livin' on a Prayer) when Kai is here,
 *  else the first solo turn in line, else the first one here with Kai's song (#2889). */
function failingTurn(s: FixtureSnapshot): { turnId: string; singer: { singerId: string }; songId: string } {
	const song = 'livin-prayer';
	const here = s.people.filter((p) => p.here).map((p) => p.singerId);
	const kai = s.turns.find((t) => t.singer.singerId === 'kai' && t.songId === song);
	if (here.includes('kai'))
		return { turnId: kai?.id ?? 'turn-kai-livin-prayer', singer: { singerId: 'kai' }, songId: song };
	const solo = s.turns.filter((t) => t.place != null && !t.partner).sort((a, b) => (a.place ?? 0) - (b.place ?? 0))[0];
	if (solo) return { turnId: solo.id, singer: solo.singer, songId: solo.songId };
	const who = here[0] ?? 'sam';
	return { turnId: `turn-${who}-${song}`, singer: { singerId: who }, songId: song };
}

/** T-01's code after a rotation (D-19), in the room code's form. */
export const ROTATED_CODE = 'REED17';
/** T-01's Code expired: the code that ran out, the prototype's (party.js `box.oldCodeShown`, "FERN 17"). */
export const EXPIRED_CODE = 'FERN17';

/** The TV screens' states (T-01 #2587, T-02, T-03, T-05), each the room or the TV facts that make it. `lastSung` is
 *  the moment's last song sung, which T-02's "Nice one" names. */
export function applyTvState(
	room: FixtureRoom,
	name: (typeof STATES)[keyof typeof STATES],
	nowMs: number,
	at: Moment,
	lastSung: SungEntry | undefined
): void {
	const s = room.snapshot;
	// T-01 is the room before its first song (T-01 §1, scene `attract`: not started; §5 "nothing playing"), in every
	// one of its states, so the moment's song leaves the stage (#2959).
	if (name === 'T-01' || (typeof name === 'string' && name.startsWith('T-01/'))) {
		s.room.started = false;
		s.now = null;
	}
	if (name === 'T-11') {
		// Between songs in a started room, the night so far was just asked for: its card holds for the server's 10 s,
		// over the moment's own recap (D-17).
		s.room.started = true;
		s.now = null;
		if (!s.people.some((p) => p.here)) setPeople(s, 1);
		room.tv.hold = { kind: 'so-far', endsAt: nowMs + TV_TIMINGS.soFarMs };
	}
	if (name === 'T-01/joined') addNewcomer(s, nowMs);
	if (name === 'T-01/waiting') room.tv.boxReady = false;
	if (name === 'T-08') {
		// Nothing on stage: the server refuses a test over a song (D-13).
		s.now = null;
		room.tv.testing = true;
	}
	if (name === 'T-01/expired') {
		// The prototype's expired code (party.js `box.oldCodeShown`) is struck, and the room has a fresh one (D-19).
		room.tv.previousCode = EXPIRED_CODE;
		s.room.code = ROTATED_CODE;
	}
	if (name === 'T-01/full') {
		setPeople(s, Number(s.room.cap));
		for (const p of s.people) p.here = true;
	}
	if (typeof name === 'string' && name.startsWith('T-02')) betweenSongs(room, name, nowMs, lastSung);
	if (typeof name === 'string' && name.startsWith('T-03')) introOnStage(room, name, nowMs, at);
	const phase = PHASE_STATES[name as keyof typeof PHASE_STATES];
	if (phase) {
		// Between songs in a started room, the phase just switched: the server's card holds for its 8 s (D-21, D-22).
		const from = s.room.phase as Phase;
		s.room.phase = phase;
		s.room.started = true;
		s.now = null;
		if (!s.people.some((p) => p.here)) setPeople(s, 1);
		room.tv.hold = { kind: 'phase', endsAt: nowMs + TV_TIMINGS.phaseMs, from, to: phase };
	}
	if ((name === 'T-05' || name === 'T-05/error' || name === 'T-05/duet') && s.now) {
		// The song on stage is still being made: found, its vocals coming out (or failed), its lyrics next. `/duet`
		// keeps the duet on stage (a crowd's is Bartholomew and Anne-Marie's, as T-04/duet's).
		if (name !== 'T-05/duet') s.now = { ...s.now, ...failingTurn(s), partner: null };
		else if (!s.now.partner) crowdDuet(s);
		const id = s.now.songId;
		s.songs = s.songs.map((x) => (x.id === id ? { ...x, state: 'prep' } : x));
		room.tv.making = {
			steps:
				name !== 'T-05/error'
					? [
							{ job: 'fetch', name: 'Found the song', state: 'done' },
							{ job: 'stems', name: 'Taking out the vocals', state: 'working' },
							{ job: 'align', name: 'Timing the lyrics', state: 'next' }
						]
					: [
							{ job: 'fetch', name: 'Found the song', state: 'done' },
							{ job: 'stems', name: 'Taking out the vocals', state: 'failed' }
						],
			readyMin: 2
		};
	}
	if (name === 'T-10' || name === 'T-10/long') featuredCard(room, name === 'T-10/long', nowMs);
	// T-04 keeps D-44's "near the end" default (DL-BLD-176): the fixtures show what the app shows.
	// T-04: 15 s left, so Next up has turned to Get ready; and a song with no lyrics.
	if (name === 'T-04/soon' && s.now) s.now.positionSec = Math.max(0, s.now.durationSec - 15);
	if (name === 'T-04/nolyrics') room.tv.lyrics = false;
	// T-04 AT-21 (TV-79): a line-timed doc, the clock 40 % through its Latin line, or 30 % through its CJK one.
	if ((name === 'T-04/line-timed' || name === 'T-04/line-timed-cjk') && s.now) {
		room.lineTimed = true;
		const cjk = name === 'T-04/line-timed-cjk';
		s.now.positionSec = (lineTimedStartMs(cjk, s.now.firstLineSec) + LINE_TIMED_MS * (cjk ? 0.3 : 0.4)) / 1000;
	}
	if (name === 'T-04/duet' && s.now && !s.now.partner) crowdDuet(s);
	// A cheer wave: twelve bursts in its one second (tv.js `cheerWave(12)`), the newest 8 as the wire sends them.
	if (name === 'T-04/wave') s.cheers.recent = reactionBursts(s, 12, nowMs).slice(-8);
	if (name === 'T-04/instrumental' && s.now) s.now.state = 'instrumental';
	if (name === 'T-04/no-tempo' && s.now?.beat) s.now.beat.bpm = null;
	if (name === 'T-12' || name === 'T-12/end' || name === 'T-12/private') {
		// The night's end is the reel's start (D-23): now, or ten minutes ago, past every card.
		const at = name === 'T-12' ? nowMs : nowMs - 600_000;
		const by = s.room.host?.by.singerId ?? 'alex';
		s.room.ended = {
			at: new Date(at).toISOString(),
			undoUntil: new Date(at + 60_000).toISOString(),
			by: { singerId: by }
		};
	}
	if (name === 'T-06/skipped' || name === 'T-06/failed') bandOverLobby(room, name === 'T-06/failed', nowMs);
	if (name === 'T-04/key-up' && s.now) s.now.keyShift = 2;
	// #5645: up 2 on a TV that can't shift live, once a worker has made it: the stage plays the made file.
	if (name === 'T-04/key-made' && s.now) {
		s.now.keyShift = 2;
		room.tv.bakedKey = 2;
	}
	// #5676 (T-04 AT-22): the breaks doc, the playhead in its solo with 24 s left, at its short break's start, 32 s from
	// the end (or nearer, with `T-04/soon`), or just after Jo skipped the solo, 4 s before its next line.
	if (BREAK_STATES.has(name) && s.now) {
		room.breaks = true;
		const at = breakAt(s.now, name);
		// The moment's own `positionAt` may be long past; the playhead counts from the load.
		if (at !== null) s.now.positionSec = at;
		s.now.positionAt = new Date(nowMs).toISOString();
	}
	if (name === 'T-04/skipped') {
		const at = new Date(nowMs).toISOString();
		const expiresAt = new Date(nowMs + TV_TIMINGS.noticeMs).toISOString();
		room.tv.notices = [
			{ id: 'fx-skip-gap', key: 'notice.skipGap', by: { singerId: 'jo' }, what: 'solo', at, expiresAt }
		];
	}
	// T-04: a top-mode notice mid-song, the host locking the room, for its 5 s from the load.
	if (name === 'T-04/notice') {
		const at = new Date(nowMs).toISOString();
		const expiresAt = new Date(nowMs + TV_TIMINGS.noticeMs).toISOString();
		const by = s.room.host?.by ?? { singerId: 'alex' };
		room.tv.notices = [{ id: 'fx-notice', key: 'notice.lock', by, what: 'all', at, expiresAt }];
	}
}

/** tv.js `show()`: a song stage with nobody singing (`#T-06/paused` at `?at=late`) borrows Theo's Mr Brightside, as
 *  T-04 always has. A moment without that song keeps its empty stage. */
export function borrowTheosSong(s: FixtureSnapshot, nowMs: number): void {
	const song = s.songs.find((x) => x.id === 'mr-brightside');
	if (!song) return;
	const at = new Date(nowMs).toISOString();
	s.now = {
		turnId: 'turn-theo-mr-brightside',
		singer: { singerId: 'theo' },
		partner: null,
		songId: song.id,
		state: 'playing',
		startedAt: at,
		positionSec: 0,
		positionAt: at,
		durationSec: song.durationSec,
		keyShift: 0,
		guideLevel: 0.35,
		lyricsUrl: null,
		canKey: true
	};
}

/** Who a T-06 band names (tv.js `actor(st.bandBy)`, `bandBy: 'sam'`, R4C-11): Sam when he is here, else the newest
 *  person here who isn't on stage or next, else the first one here (#2909). */
export function bandActor(s: FixtureSnapshot): { singerId: string } | undefined {
	const here = s.people.filter((p) => p.here).map((p) => p.singerId);
	if (here.includes('sam')) return { singerId: 'sam' };
	const next = s.turns.filter((t) => t.place !== null).sort((a, b) => a.place! - b.place!)[0];
	const busy = [s.now?.singer, s.now?.partner, next?.singer, next?.partner].map((x) => x?.singerId);
	const id = here.filter((x) => !busy.includes(x)).at(-1) ?? here[0];
	return id ? { singerId: id } : undefined;
}

/** T-06's timed bands over T-02 (#2115): the song on stage just ended, skipped by someone here (`bandActor`, read
 *  while it was still on stage) or because it couldn't play (D-11: party.js's failing turn, as T-05's, naming its
 *  singer), so the TV is sent that notice for its 5 s. */
function bandOverLobby(room: FixtureRoom, failed: boolean, nowMs: number): void {
	const s = room.snapshot;
	if (failed && s.now) s.now = { ...s.now, ...failingTurn(s), partner: null };
	const by = failed ? s.now?.singer : bandActor(s);
	// D-11: a failed turn keeps its spot as `picking` (tv.js `qrow`'s "Picking another song"); betweenSongs drops the
	// turn on stage, as for a song that ended.
	const spot = failed ? s.turns.findIndex((t) => t.id === s.now?.turnId) : -1;
	const kept = s.turns[spot];
	betweenSongs(room, 'T-02', nowMs);
	// It keeps the stage's slot, first in the line (the prototype's queue keeps the entry, #4305).
	if (kept) {
		for (const t of s.turns) if (t.place != null) t.place += 1;
		s.turns.unshift({ ...kept, status: 'picking', place: 1 });
	}
	if (room.tv.last) room.tv.last.skipped = true;
	if (!by) return;
	const at = new Date(nowMs).toISOString();
	const expiresAt = new Date(nowMs + TV_TIMINGS.bandMs).toISOString();
	room.tv.notices = [{ id: 'fx-band', key: failed ? 'fail.tv' : 'notice.skip', by, at, expiresAt }];
}

const PHASE_STATES = { 'T-09/warmup': 'warmup', 'T-09/peak': 'peak', 'T-09/late': 'late' } as const;

export const CROWD = /^crowd\d+$/;
/** T-02's long open calls (#5040): who asks, for "Bohemian Rhapsody (Remastered 2011)". */
const OPEN_LONG = { 'T-02/open-long': 'Maximiliana', 'T-02/open-wide': 'WWWWWWWWWWWWWWWW' } as const;

/** T-04/duet at a crowd (tv.js `CROWD_DUET`): Bartholomew sings his song in the line with Anne-Marie, so it leaves
 *  the line. A crowd without both of them keeps its stage. */
function crowdDuet(s: FixtureSnapshot): void {
	const turn = s.turns.find((t) => t.singer.singerId === 'bart' && !t.partner);
	if (!s.now || !turn || !s.people.some((p) => p.singerId === 'anne')) return;
	const song = s.songs.find((x) => x.id === turn.songId);
	s.now = {
		...s.now,
		turnId: turn.id,
		singer: turn.singer,
		partner: { singerId: 'anne' },
		songId: turn.songId,
		durationSec: song?.durationSec ?? s.now.durationSec
	};
	s.turns = s.turns.filter((t) => t !== turn);
}

/** party.js's Belters crate, its first three songs, as `scripts/fixtures-from-party.mjs` writes a song: what tv.js's
 *  T-10 shows at every moment, ready (#2910). */
const BELTERS: readonly FixtureSong[] = [
	{ id: 'total-eclipse', title: 'Total Eclipse of the Heart', artist: 'Bonnie Tyler', year: 1983, durationSec: 335 },
	{ id: 'survive', title: 'I Will Survive', artist: 'Gloria Gaynor', year: 1978, durationSec: 198 },
	{ id: 'rolling-deep', title: 'Rolling in the Deep', artist: 'Adele', year: 2010, durationSec: 228 }
].map((x, i) => ({
	...x,
	state: 'ready',
	duet: false,
	hasGuide: false,
	signColour: (['pink', 'lilac', 'orange'] as const)[i]!
}));

/** T-10's states (#2120): between songs, a crate was just featured, picked by Alex when Alex is here (party.js
 *  `crates`), so its card holds for the server's 10 s (D-09, D-21). `long` names it at the 24-character cap. */
function featuredCard(room: FixtureRoom, long: boolean, nowMs: number): void {
	const s = room.snapshot;
	s.room.started = true;
	s.now = null;
	if (!s.people.some((p) => p.here)) setPeople(s, 1);
	for (const song of BELTERS) if (!s.songs.some((x) => x.id === song.id)) s.songs.push({ ...song });
	const songs = BELTERS.map((song) => s.songs.find((x) => x.id === song.id)!);
	const alex = s.people.some((p) => p.singerId === 'alex');
	room.tv.featuredCrate = {
		id: 'belters',
		name: long ? 'Songs for the whole room' : 'Belters',
		songs,
		...(alex && { by: { singerId: 'alex' } })
	};
	room.tv.hold = { kind: 'featured', endsAt: nowMs + TV_TIMINGS.featuredMs };
}

/** T-02's states (ENC-TVL-602): the room is between songs, the song on stage gone. "Nice one" names the moment's last
 *  song sung (`sung`), as the prototype's `#T-02` does (party.js `last`, #2851); T-06's band names the song on stage
 *  instead (`sung` absent), the one just cut short. `T-02/open` asks anyone to sing the next waiting turn with them;
 *  `T-02/held` holds the hero's song and the Then card's first row, so both On hold tags show (DL-BLD-173).
 *  `T-02/join` is the room as it is: the prototype's newcomer is the newest person already here,
 *  so nobody is added (#2852), and a cold load lights nobody (WhosHere lights a change, not the first paint). */
function betweenSongs(room: FixtureRoom, name: string, nowMs: number, sung?: SungEntry): void {
	const s = room.snapshot;
	s.room.started = true;
	const endedAt = new Date(nowMs).toISOString();
	if (sung)
		room.tv.last = {
			turnId: sung.turnId,
			songId: sung.songId,
			singer: sung.singer,
			...(sung.partner && { partner: sung.partner }),
			skipped: false,
			endedAt
		};
	if (s.now) {
		if (!sung)
			room.tv.last = {
				turnId: s.now.turnId,
				songId: s.now.songId,
				singer: s.now.singer,
				...(s.now.partner && { partner: s.now.partner }),
				skipped: false,
				endedAt
			};
		s.turns = s.turns.filter((t) => t.id !== s.now!.turnId);
		s.now = null;
	}
	const waiting = s.turns.filter((t) => t.place !== null).sort((a, b) => a.place! - b.place!);
	// An open call has nobody yet (#3856): Priya asks alone, as the prototype's "Priya needs a partner".
	const call = waiting[1];
	const long = OPEN_LONG[name as keyof typeof OPEN_LONG];
	if ((name === 'T-02/open' || long) && call) Object.assign(call, { partner: null, duet: { state: 'open' } });
	// #5040's probe and review: a long name and song, and 16 wide letters, which the card must hold with its "Say
	// yes" whole.
	if (long && call) {
		for (const p of s.people) if (p.singerId === call.singer.singerId) p.name = p.firstName = long;
		for (const song of s.songs) if (song.id === call.songId) song.title = 'Bohemian Rhapsody (Remastered 2011)';
	}
	if (name === 'T-02/held') for (const w of waiting.slice(0, 2)) w.status = 'held';
	if (name === 'T-02/surprise' && waiting[0]) surpriseFor(s, waiting[0]);
	if (name === 'T-02/empty') s.turns = [];
	if (name === 'T-02/nospace') addWarning(s, { id: 'space', key: 'storage' });
	if (name === 'T-02/notice') {
		// party.js `seedNotes`: Alex takes host and locks Skip; both notices hold while the screen is up.
		setHost(s, 'alex', nowMs);
		if (s.room.host) s.room.host.locks = ['skip'];
		const expiresAt = new Date(nowMs + TV_TIMINGS.bandMs).toISOString();
		room.tv.notices = [
			{ id: 'fx-host', key: 'notice.host', by: { singerId: 'alex' }, at: endedAt, expiresAt },
			{ id: 'fx-lock', key: 'notice.lock', by: { singerId: 'alex' }, what: 'skip', at: endedAt, expiresAt }
		];
	}
	if (name === 'T-02/notices') {
		// #4447: as `/notice`, then Alex takes a song out and Sam joins: two notices the host chip doesn't say, so one
		// holds the row with "+ 1 more".
		setHost(s, 'alex', nowMs);
		if (s.room.host) s.room.host.locks = ['skip'];
		const expiresAt = new Date(nowMs + TV_TIMINGS.bandMs).toISOString();
		const by = { singerId: 'alex' };
		room.tv.notices = [
			{ id: 'fx-host', key: 'notice.host', by, at: endedAt, expiresAt },
			{ id: 'fx-lock', key: 'notice.lock', by, what: 'skip', at: endedAt, expiresAt },
			{ id: 'fx-line', key: 'notice.line', by, what: 'remove', name: 'Kai', at: endedAt, expiresAt },
			{ id: 'fx-join', key: 'notice.join', by: { singerId: 'sam' }, at: endedAt, expiresAt }
		];
	}
}

/** T-03's states (#2112, the prototype's picks): a turn takes the stage in its intro, which ends 5 s from now
 *  (`INTRO_FIXTURE_MS`). `T-03` the first in the line; `/duet` Bartholomew & Anne-Marie at a crowd moment (Bartholomew's turn, Anne-Marie
 *  with him), else Priya & Mina's; `/room` the first in the line as a room song; `/last` Sam's, the night's last;
 *  `/calling` the first in the line, called (§5 Calling, #5161). */
function introOnStage(room: FixtureRoom, name: string, nowMs: number, at: Moment): void {
	const s = room.snapshot;
	const waiting = s.turns.filter((t) => t.place !== null).sort((a, b) => a.place! - b.place!);
	const crowd = at.startsWith('crowd');
	const by = (id: string, duet = false) => waiting.find((t) => t.singer.singerId === id && (!duet || t.partner));
	const pick =
		(name === 'T-03/duet' ? (crowd ? by('bart') : by('priya', true)) : name === 'T-03/last' ? by('sam') : undefined) ??
		waiting[0];
	if (!pick) return;
	const partner = name === 'T-03/duet' && crowd ? { singerId: 'anne' } : pick.partner;
	const song = s.songs.find((x) => x.id === pick.songId);
	// `/lead-in` (DL-OWN-22, 04 TV-78): the song's first line is 8 s in, so it plays from the intro's start.
	const leadIn = name === 'T-03/lead-in';
	s.room.started = true;
	s.now = {
		turnId: pick.id,
		singer: pick.singer,
		partner,
		songId: pick.songId,
		state: leadIn ? 'playing' : 'intro',
		startedAt: leadIn ? new Date(nowMs).toISOString() : null,
		positionSec: 0,
		positionAt: new Date(nowMs).toISOString(),
		durationSec: song?.durationSec ?? 0,
		keyShift: pick.keyShift,
		guideLevel: pick.guideLevel,
		lyricsUrl: null,
		firstLineSec: leadIn ? LEAD_IN_FIXTURE_SEC : null,
		canKey: true,
		...(name === 'T-03/room' && { forRoom: true as const }),
		...(name === 'T-03/calling' && { calling: true as const })
	};
	s.turns = s.turns.filter((t) => t.id !== pick.id);
	if (name === 'T-03/last') {
		s.room.lastCall = true;
		s.turns = [];
	}
	room.tv.introEndsAt = nowMs + (leadIn ? (LEAD_IN_FIXTURE_SEC - 2) * 1000 : INTRO_FIXTURE_MS);
}
const INTRO_FIXTURE_MS = 5_000;

/** The lead-in fixtures' first sung line, seconds (T-03 test 11, G-24-AT-17). */
export const LEAD_IN_FIXTURE_SEC = 8;

/** Rooms that already had a `T-01/joined` in this load: each one after the first is one more person in. */
const joinedOnce = new WeakSet<FixtureSnapshot>();

/** `T-01/joined`: Theo comes in now, after everyone else (the moments are dated on the party's night, which can be
 *  later than the clock), so he is the newest here. Where Theo is already here, the first join is the moment's newest,
 *  added by nobody (the prototype's `st.here[last]`, as T-02's #2852); each join after that is a guest. */
function addNewcomer(s: FixtureSnapshot, nowMs: number): void {
	const theo = !s.people.some((p) => p.singerId === 'theo');
	const first = !joinedOnce.has(s);
	joinedOnce.add(s);
	if (!theo && first) return;
	const n = s.people.length + 1;
	const last = Math.max(0, ...s.people.map((p) => Date.parse(p.joinedAt)));
	s.people.push({
		singerId: theo ? 'theo' : `stress-${n}`,
		name: theo ? 'Theo' : `Guest ${n}`,
		firstName: theo ? 'Theo' : `Guest ${n}`,
		slot: theo ? 3 : ((((n - 1) % 10) + 1) as Person['slot']),
		here: true,
		away: false,
		isHost: false,
		joinedAt: new Date(Math.max(nowMs, last + 60_000)).toISOString(),
		sungTonight: 0
	});
}
