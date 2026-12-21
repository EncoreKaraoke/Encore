// ENC-API-055 (D-17, OPEN-Q10, DL-BLD-39, DL-BLD-59): the server's one recap pass over tonight's turns, through the
// shared recapOf(): what counts as sung, opted-out people counted but never named, and songs carried inline.
import { expect, test } from 'bun:test';
import { signColourOf, type Media, type PublicSinger } from '$lib/contract';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { NightLog, SUNG_MIN_PLAY_MS, type TurnEnd } from '$lib/server/nights/repository';
import { countsAsSung, recapNow } from '$lib/server/nights/recap';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const T0 = 1_700_000_000_000;
const ROOM = 'room-1';
const TITLES: Record<string, string> = {
	m1: 'Fly Away',
	m2: 'Mayday',
	m3: 'Jolene',
	m4: 'Valerie',
	m5: 'Wonderwall'
};

function setup() {
	const singers = ['ana', 'ben', 'cy', 'dee', 'eve', 'maya', 'mina', 'priya', 'ruth', 'theo'];
	const db = seedRows(migratedDb(), { participants: singers, room: ROOM });
	const nights = new NightLog(db);
	const mediaById = new Map<string, Media>(
		Object.entries(TITLES).map(([id, title]) => [id, { id, title, artist: `${title} band` } as Media])
	);
	const app = { nights, activeRoomId: ROOM, mediaById, now: () => T0 } as never;
	let n = 0;
	/** One turn that ended at the clock: `playMs` of playback, `cheers` people cheering. */
	const sing = (
		singerId: string,
		mediaId: string,
		opts: { playMs?: number; end?: TurnEnd; cheers?: number; partner?: string } = {}
	) => {
		n++;
		const startedAt = T0 - 3_600_000 + n * 600_000;
		const turn = {
			roomId: ROOM,
			singerId,
			personId: null,
			mediaId,
			entryId: `e${n}`,
			startedAt,
			endedAt: startedAt + (opts.playMs ?? 200_000),
			end: opts.end ?? 'finished',
			keyShift: 0,
			guideLevel: null,
			...(opts.partner ? { partnerSingerId: opts.partner, partnerPersonId: null } : {})
		};
		const fans = Array.from({ length: opts.cheers ?? 0 }, (_, i) => `fan-${n}-${i}`);
		seedRows(db, { participants: fans, room: ROOM });
		const counts = {
			keyChanges: 0,
			cheerers: new Map(fans.map((id) => [id, { by: { singerId: id }, at: startedAt }]))
		};
		// As recordTurn does: an opted-out singer's turn is held, never written.
		if (nights.isRecording([singerId])) nights.record(turn, counts);
		else nights.holdUnkept(turn, counts);
	};
	return { nights, sing, pass: (here = 8) => recapNow(app, here) };
}

test('#4880: tonight starts at End the night: a song from before the close is the closed night’s, not the next party’s', () => {
	const { nights, sing, pass } = setup();
	sing('ana', 'm1', { cheers: 3 }); // starts at T0 - 50 min
	nights.close(ROOM, T0 - 45 * 60_000);
	expect(pass().recap.songs).toBe(0);
	sing('ben', 'm2'); // starts at T0 - 40 min, in the next party
	expect(pass().recap).toMatchObject({ songs: 1, singers: 1 });
});

test('DL-BLD-59: a 10 s skip counts nowhere; a 45 s skip and End song at 60 s count; a failed turn never does', () => {
	const { sing, pass } = setup();
	sing('ana', 'm1', { end: 'skipped', playMs: 10_000, cheers: 6 });
	sing('ben', 'm2', { end: 'skipped', playMs: 45_000, cheers: 2 });
	// End song is a skip by the singer: the turn ended early, after 60 s.
	sing('cy', 'm3', { end: 'skipped', playMs: 60_000, cheers: 3 });
	sing('dee', 'm4', { end: 'finished', cheers: 4 });
	sing('eve', 'm5', { end: 'failed', playMs: 0, cheers: 7 });

	const { recap, mine } = pass();
	expect(recap).toMatchObject({ songs: 3, singers: 3, cheers: 9, people: 8, privateCount: 0 });
	expect(recap.loud?.turnId).toBe('e4');
	expect(recap.firsts.map((p) => p.singerId)).toEqual(['ben', 'cy', 'dee']);
	expect(JSON.stringify(recap)).not.toContain('ana');
	expect(JSON.stringify(recap)).not.toContain('eve');
	expect(mine('ana')).toEqual([]);
	expect(mine('eve')).toEqual([]);
	expect(mine('ben').map((m) => m.songId)).toEqual(['m2']);
});

test('the rule is the same 30 s the SQL uses', () => {
	const at = (playMs: number, end: TurnEnd) => countsAsSung({ end, startedAt: 0, endedAt: playMs });
	expect([at(SUNG_MIN_PLAY_MS - 1, 'skipped'), at(SUNG_MIN_PLAY_MS, 'skipped')]).toEqual([false, true]);
	expect([at(1_000, 'finished'), at(300_000, 'failed')]).toEqual([true, false]);
});

test('OD-12: an opted-out loudest singer is counted, never named anywhere in the payload', () => {
	const { nights, sing, pass } = setup();
	nights.setRecording(['maya'], false, T0);
	sing('theo', 'm1', { cheers: 5 });
	// The loudest song of the night is Maya's own, and her duet with Ruth is next: neither may name her.
	sing('maya', 'm2', { cheers: 9 });
	sing('ruth', 'm3', { cheers: 8, partner: 'maya' });
	sing('ruth', 'm4', { cheers: 2, partner: 'theo' });

	const { recap, mine } = pass();
	expect(recap).toMatchObject({ songs: 4, singers: 3, cheers: 24, privateCount: 1 });
	// The loudest song that names nobody who opted out.
	expect(recap.loud).toMatchObject({ turnId: 'e1', singer: { singerId: 'theo' }, cheers: 5 });
	expect(recap.duets.map((d) => d.songId)).toEqual(['m4']);
	expect(recap.firsts.map((p) => p.singerId)).toEqual(['theo', 'ruth']);

	// The room snapshot and the TV's copy of it carry no trace of her.
	const room = buildRoomSnapshot(sync([]), IDLE, { ...facts(undefined), recap, tonight: mine });
	const sent = JSON.stringify(room.recap);
	expect(sent).not.toContain('maya');
	expect(sent).not.toContain('Maya');
	expect(sent).not.toContain('Mayday');

	// Hers alone: her own phone still lists both her songs, newest first; Ruth's lists their duet without her.
	expect(mine('maya').map((m) => [m.songId, m.cheers, m.partner?.singerId])).toEqual([
		['m3', 8, 'ruth'],
		['m2', 9, undefined]
	]);
	expect(mine('ruth').map((m) => [m.songId, m.partner?.singerId])).toEqual([
		['m4', 'theo'],
		['m3', undefined]
	]);
});

test('DL-BLD-39: with the line empty and the song map pruned, every title the recap names is carried inline', () => {
	const { sing, pass } = setup();
	sing('theo', 'm1', { cheers: 7 });
	sing('priya', 'm3', { cheers: 6, partner: 'mina' });
	const { recap, mine } = pass();
	const room = buildRoomSnapshot(sync([]), IDLE, { ...facts('mina'), recap, tonight: mine });
	expect(room.turns).toEqual([]);
	expect(room.songs).toEqual([]);
	expect(room.recap.loud?.song).toEqual({
		id: 'm1',
		title: 'Fly Away',
		artist: 'Fly Away band',
		signColour: signColourOf('m1')
	});
	expect(room.recap.duets.map((d) => d.song.title)).toEqual(['Jolene']);
	expect(room.me.tonight).toEqual([
		{
			songId: 'm3',
			song: { id: 'm3', title: 'Jolene', artist: 'Jolene band', signColour: signColourOf('m3') },
			cheers: 6,
			partner: { singerId: 'priya' }
		}
	]);
});

test('one pass per broadcast: the same object until a turn is written or the headcount moves', () => {
	const { sing, pass } = setup();
	sing('theo', 'm1', { cheers: 1 });
	const a = pass();
	expect(pass()).toBe(a);
	expect(pass(9)).not.toBe(a);
	const b = pass(9);
	sing('ana', 'm2');
	expect(pass(9)).not.toBe(b);
	expect(pass(9).recap.songs).toBe(2);
});

test('nothing sung tonight: zeros and the headcount', () => {
	const { pass } = setup();
	expect(pass(3).recap).toEqual({
		songs: 0,
		singers: 0,
		people: 3,
		cheers: 0,
		loud: null,
		duets: [],
		firsts: [],
		privateCount: 0
	});
});

const SINGERS: PublicSinger[] = ['mina', 'priya', 'theo'].map((id) => ({
	id,
	displayName: id[0]!.toUpperCase() + id.slice(1),
	slot: 1,
	color: '#e5484d',
	joinedAt: T0
}));
const IDLE = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};
/** The room after the last turn left: no line, no songs in the map. */
function sync(media: Media[]): Sync {
	return { type: 'queue:sync', rev: 1, entries: [], singers: SINGERS, media, online: ['mina'], away: [] };
}
function facts(viewer: string | undefined) {
	return factsFor({
		roomId: ROOM,
		code: 'ABC123',
		viewer,
		tvStatus: 'ok' as const,
		now: T0,
		cheers: EMPTY_CHEERS,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(1)
	});
}
