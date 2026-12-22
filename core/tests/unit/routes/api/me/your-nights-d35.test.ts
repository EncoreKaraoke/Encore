// ENC-API-135 (D-35; G-33, G-34, G-37, G-29): Your nights, a past night, Tonight, Keep my nights, Log out and Delete
// history. Contract tests per endpoint: the ApiOk shape, each refused role (401 not_joined, 403 forbidden), 404 for a
// night that is not yours, `bad_request` from the guards, the shared write limit and the 500.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb, seedCheerers } from '$lib/server/db/test-db';
import { HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { DEVICE_COOKIE, PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { NightLog, NIGHT_GAP_MS, type TurnEnd } from '$lib/server/nights/repository';
import { recapNow } from '$lib/server/nights/recap';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { signColourOf } from '$lib/contract';
import { nightDate, nightDay } from '$lib/server/nights/history';
import { thumbKey } from '$lib/server/media/thumbs';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { nightOptOuts, nights, performances } from '$lib/server/db/schema';
import {
	isEmptyRequest,
	isKeepNightsRequest,
	type MeNights,
	type NightRecap,
	type TonightRecap
} from '$lib/contract/nights';
import { POST as keepPost, DELETE as forgetMe } from '$routes/api/me/keep/+server';
import { GET as listNights } from '$routes/api/me/nights/+server';
import { GET as oneNight } from '$routes/api/me/nights/[id]/+server';
import { GET as tonight } from '$routes/api/me/nights/tonight/+server';
import { PUT as putKeep } from '$routes/api/me/nights/keep/+server';
import { DELETE as logOut } from '$routes/api/me/session/+server';
import { accountOf } from '$lib/server/singers/me';
import { DELETE as deleteHistory } from '$routes/api/me/history/+server';
import { POST as leave } from '$routes/api/room/leave/+server';
import { EMPTY_SONG_PROFILE, type ApiOk, type Media } from '$lib/contract';
import { en } from '$lib/copy/en';
import { routeEvent } from '../../../server/http/route-event';
import { factsFor, nothingSung, WARMUP } from '../../../server/realtime/room-facts';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = Date.parse('2026-11-14T20:00:00Z');
const HOUR = 3_600_000;

const song = (id: string, title: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title,
	artist: `${title} band`,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-test'),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		mediaById: new Map(
			[
				['m1', 'Fly Away'],
				['m2', 'Mayday'],
				['m3', 'Jolene']
			].map(([id, t]) => [id!, song(id!, t!)])
		),
		publish: () => {},
		// Delete me reads the queue for turns still held (this room holds none) and clears the search log.
		state: { entries: [] as { singerId: string }[] },
		searchLog: new SearchLog(db),
		lyricsReports: new LyricsReports(db),
		// A history row's song is held while nothing can make it (D-12); this room can.
		workerHub: { canMake: () => true },
		outbox: quietOutbox(),
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}
type App = ReturnType<typeof installApp>;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function phone(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		values,
		cookies: {
			get: (n: string) => values.get(n),
			set: (n: string, v: string) => void values.set(n, v),
			delete: (n: string) => void values.delete(n)
		}
	};
}
type Phone = ReturnType<typeof phone>;

function event(path: string, method: string, p: Phone, body?: unknown, params: Record<string, string> = {}) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
	return routeEvent({ request, url, cookies: p.cookies, route: { id: path }, params }) as never;
}

function guest(app: App, name: string) {
	const s = app.singers.create(name, 1, app.now(), app.activeRoomId);
	return { id: s.id, p: phone({ [SESSION_COOKIE]: s.sessionToken }) };
}

/** A guest who sang and tapped Keep me: the singer cookie and the device cookie, naming one person. */
async function kept(app: App, name: string) {
	const g = guest(app, name);
	app.singers.markSang(g.id, app.now());
	expect((await keepPost(event('/api/me/keep', 'POST', g.p))).status).toBe(200);
	const personId = app.singers.byId(g.id)!.personId!;
	return { ...g, personId };
}

let seq = 0;
/** One turn that ended `playMs` after the clock, with `cheers` people. Advances the clock past it. */
function sing(
	app: App,
	singerId: string,
	mediaId: string,
	opts: { cheers?: number; end?: TurnEnd; playMs?: number; partner?: string; personId?: string | null } = {}
) {
	const startedAt = app.clock;
	const endedAt = startedAt + (opts.playMs ?? 200_000);
	const turn = {
		roomId: app.activeRoomId,
		singerId,
		personId: opts.personId ?? app.singers.byId(singerId)?.personId ?? null,
		mediaId,
		entryId: `e${++seq}`,
		startedAt,
		endedAt,
		end: opts.end ?? 'finished',
		keyShift: 0,
		guideLevel: null,
		...(opts.partner ? { partnerSingerId: opts.partner, partnerPersonId: null } : {})
	};
	const counts = {
		keyChanges: 0,
		cheerers: seedCheerers(
			app.db,
			Array.from({ length: opts.cheers ?? 0 }, (_, i) => `fan-${seq}-${i}`),
			startedAt,
			app.activeRoomId
		)
	};
	if (app.nights.isRecording([singerId, turn.personId])) app.nights.record(turn, counts);
	else app.nights.holdUnkept(turn, counts);
	app.clock = endedAt + 60_000;
}
const nextNight = (app: App) => void (app.clock += NIGHT_GAP_MS + HOUR);

async function data<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	return ((await res.json()) as ApiOk<T>).data;
}
async function refused(res: Response, status: number, code: string) {
	expect(res.status).toBe(status);
	expect(await res.json()).toMatchObject({ ok: false, code });
}

const list = (p: Phone) => listNights(event('/api/me/nights', 'GET', p));
const night = (p: Phone, id: string) => oneNight(event(`/api/me/nights/${id}`, 'GET', p, undefined, { id }));
const keep = (p: Phone, body: unknown) => putKeep(event('/api/me/nights/keep', 'PUT', p, body));
const history = (p: Phone, body?: unknown) => deleteHistory(event('/api/me/history', 'DELETE', p, body));
const session = (p: Phone, body?: unknown) => logOut(event('/api/me/session', 'DELETE', p, body));

// GET /api/me/nights

test('GET /api/me/nights: ApiOk<MeNights>, ended nights only, newest first, with count = nights.length', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const maya = guest(app, 'Maya');
	sing(app, theo.id, 'm1', { cheers: 3 });
	sing(app, theo.id, 'm2', { cheers: 7 });
	sing(app, maya.id, 'm3', { cheers: 9 });
	const first = app.nights.historyOf({ singerId: theo.id, personId: null }, app.clock + NIGHT_GAP_MS)[0]!.n;
	nextNight(app);
	sing(app, theo.id, 'm3', { cheers: 1 });
	// The second night is still going: not listed yet.
	let got = await data<MeNights>(await list(theo.p));
	expect(got).toMatchObject({ keep: true, count: 1 });
	nextNight(app);
	got = await data<MeNights>(await list(theo.p));
	expect(got.count).toBe(2);
	expect(got.nights).toHaveLength(got.count);
	expect(got.nights[1]).toEqual({
		id: first.id,
		date: nightDate(first.startedAt, null),
		place: en.you.nights.placeUnknown,
		songCount: 2,
		cheers: 10,
		cheersUnit: 'people',
		bestSongId: 'm2',
		bestSong: {
			id: 'm2',
			title: 'Mayday',
			artist: 'Mayday band',
			durationSec: 200,
			state: 'ready',
			duet: false,
			hasGuide: false,
			signColour: signColourOf('m2')
		}
	});
	// Newest first; Maya's cheers are hers.
	expect(got.nights[0]).toMatchObject({ songCount: 1, cheers: 1, bestSongId: 'm3' });
});

test('#5942: a night’s songs carry the box’s cover path as `art`, in the list and the recap; none carries none', async () => {
	const app = installApp();
	const cover = 'https://i.ytimg.com/vi/m2/mqdefault.jpg';
	app.mediaById.set('m2', { ...app.mediaById.get('m2')!, thumbnail: cover });
	const theo = guest(app, 'Theo');
	sing(app, theo.id, 'm1', { cheers: 1 });
	sing(app, theo.id, 'm2', { cheers: 7 });
	nextNight(app);
	const art = `/api/songs/m2/cover?v=${thumbKey(cover).slice(0, 12)}`;
	const [n] = (await data<MeNights>(await list(theo.p))).nights;
	expect(n!.bestSong?.art).toBe(art);
	const recap = await data<NightRecap>(await night(theo.p, n!.id));
	expect(Object.fromEntries(recap.songs.map((s) => [s.id, s.art]))).toEqual({ m1: undefined, m2: art });
});

test('the date is "Sat 14 Nov" in the phone’s zone; a night with a stored place shows it', async () => {
	expect(nightDate(Date.parse('2026-11-14T20:00:00Z'), 'Europe/London')).toBe('Sat 14 Nov');
	expect(nightDate(Date.parse('2026-11-14T20:00:00Z'), 'Pacific/Kiritimati')).toBe('Sun 15 Nov');
	// G-34's picture name (#4980, DL-BLD-193): the same day, numeric.
	expect(nightDay(Date.parse('2026-11-14T20:00:00Z'), 'Europe/London')).toBe('2026-11-14');
	expect(nightDay(Date.parse('2026-11-14T20:00:00Z'), 'Pacific/Kiritimati')).toBe('2026-11-15');
	const app = installApp();
	const theo = guest(app, 'Theo');
	sing(app, theo.id, 'm1');
	app.db.update(nights).set({ place: "Theo's flat" }).run();
	nextNight(app);
	expect((await data<MeNights>(await list(theo.p))).nights[0]!.place).toBe("Theo's flat");
});

test('kept: the person’s nights from every phone; a guest cookie alone reads only its own', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	sing(app, theo.id, 'm1');
	nextNight(app);
	const later = app.singers.create('Theo', 1, app.now(), app.activeRoomId, theo.personId);
	sing(app, later.id, 'm2');
	nextNight(app);
	const laterPhone = phone({
		[SESSION_COOKIE]: later.sessionToken,
		[DEVICE_COOKIE]: theo.p.values.get(DEVICE_COOKIE)!
	});
	expect((await data<MeNights>(await list(laterPhone))).count).toBe(2);
	expect((await data<MeNights>(await list(phone({ [SESSION_COOKIE]: later.sessionToken })))).count).toBe(1);
});

test('with Keep off the list is empty: G-33’s switch-off block', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	sing(app, theo.id, 'm1');
	nextNight(app);
	await data(await keep(theo.p, { keep: false }));
	expect(await data<MeNights>(await list(theo.p))).toEqual({ keep: false, count: 0, nights: [] });
});

test('#4018: with Keep off a kept night is 404 too, as the list hides it; Keep back on shows it again', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	sing(app, theo.id, 'm1');
	nextNight(app);
	const id = (await data<MeNights>(await list(theo.p))).nights[0]!.id;
	await data(await keep(theo.p, { keep: false }));
	await refused(await night(theo.p, id), 404, 'not_found');
	await data(await keep(theo.p, { keep: true }));
	expect((await data<NightRecap>(await night(theo.p, id))).id).toBe(id);
	expect((await data<MeNights>(await list(theo.p))).count).toBe(1);
});

// PUT /api/me/nights/keep

test('Keep my nights is the recording flag inverted: keep false ⇔ a night_opt_outs row for the subject', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const rows = () =>
		app.db
			.select()
			.from(nightOptOuts)
			.all()
			.map((r) => r.personId ?? r.singerId);
	expect(await data(await keep(theo.p, { keep: false }))).toEqual({ keep: false });
	expect(rows()).toEqual([theo.id]);
	expect(await data(await keep(theo.p, { keep: true }))).toEqual({ keep: true });
	expect(rows()).toEqual([]);
	// A kept person's opt-out is theirs too, so another phone of theirs reads it at its next load.
	const ana = await kept(app, 'Ana');
	await data(await keep(ana.p, { keep: false }));
	expect(rows().sort()).toEqual([ana.id, ana.personId].sort());
});

test('PUT keep: the guard refuses any body but { keep: boolean } with 400 bad_request', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	for (const body of [{ keep: 'no' }, {}, { keep: true, extra: 1 }, [true], 'true', '{oops'])
		await refused(await keep(theo.p, body), 400, 'bad_request');
	expect(isKeepNightsRequest({ keep: false })).toBe(true);
	expect(isKeepNightsRequest({ recording: false })).toBe(false);
	expect(isEmptyRequest(undefined)).toBe(true);
	expect(isEmptyRequest({})).toBe(true);
	expect(isEmptyRequest({ a: 1 })).toBe(false);
	expect(isEmptyRequest(null)).toBe(false);
});

test('Keep turned off mid-night: Tonight still answers, and the night is not written when it ends', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	sing(app, theo.id, 'm1', { cheers: 4 });
	await data(await keep(theo.p, { keep: false }));
	const live = await data<TonightRecap>(await tonight(event('/api/me/nights/tonight', 'GET', theo.p)));
	expect(live.mine.map((m) => m.songId)).toEqual(['m1']);
	expect(live.room.songs).toBe(1);
	// Counted, never named, as for anyone who does not keep their nights (OD-12).
	expect(recapNow(app as never).recap).toMatchObject({ songs: 1, cheers: 4, privateCount: 1, loud: null });
	app.nights.close(app.activeRoomId, app.clock);
	expect(app.db.select().from(performances).all()).toEqual([]);
	// The close ends tonight: the next party's recap starts empty (#4880).
	expect(recapNow(app as never).recap.songs).toBe(0);
});

// GET /api/me/nights/{id}

test('GET /api/me/nights/{id}: ApiOk<NightRecap>, your songs in order; top and singers from the whole night', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const maya = guest(app, 'Maya');
	const ana = guest(app, 'Ana');
	sing(app, maya.id, 'm3', { cheers: 2 });
	sing(app, theo.id, 'm1', { cheers: 5 });
	sing(app, ana.id, 'm3', { cheers: 1 });
	sing(app, theo.id, 'm2', { cheers: 8, partner: maya.id });
	nextNight(app);
	const id = (await data<MeNights>(await list(theo.p))).nights[0]!.id;
	const recap = await data<NightRecap>(await night(theo.p, id));
	expect(recap).toMatchObject({
		id,
		place: en.you.nights.placeUnknown,
		cheers: 13,
		cheersUnit: 'people',
		bestSongId: 'm2',
		// G-34's duet card names them, so the first name comes with the ref.
		with: { singerId: maya.id, firstName: 'Maya' },
		top: 'Jolene',
		singers: 3
	});
	expect(recap.songs.map((s) => s.title)).toEqual(['Fly Away', 'Mayday']);
	// The partner's view of the same duet names the lead.
	expect((await data<NightRecap>(await night(maya.p, id))).with).toEqual({ singerId: theo.id, firstName: 'Theo' });
});

test('GET /api/me/nights/{id}: a partner who stops keeping their nights, or deletes themselves, is never named', async () => {
	for (const leaveBy of ['keep-off', 'delete-me'] as const) {
		const app = installApp();
		const theo = guest(app, 'Theo');
		const maya = await kept(app, 'Maya');
		sing(app, theo.id, 'm1', { cheers: 3 });
		sing(app, theo.id, 'm2', { cheers: 8, partner: maya.id });
		nextNight(app);
		const id = (await data<MeNights>(await list(theo.p))).nights[0]!.id;
		expect((await data<NightRecap>(await night(theo.p, id))).with?.firstName).toBe('Maya');
		if (leaveBy === 'keep-off') expect((await keep(maya.p, { keep: false })).status).toBe(200);
		else expect((await forgetMe(event('/api/me/keep', 'DELETE', maya.p))).status).toBe(200);
		// The duet stays Theo's, without naming who asked to be left out (#2434).
		const recap = await data<NightRecap>(await night(theo.p, id));
		expect(recap.with, leaveBy).toBeUndefined();
		expect(
			recap.songs.map((s) => s.id),
			leaveBy
		).toEqual(['m1', 'm2']);
	}
});

test('404 not_found for a night that is not yours, one still going, one deleted, and the reserved id', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	const maya = guest(app, 'Maya');
	sing(app, theo.id, 'm1');
	nextNight(app);
	const id = (await data<MeNights>(await list(theo.p))).nights[0]!.id;
	await refused(await night(maya.p, id), 404, 'not_found');
	await refused(await night(theo.p, 'tonight'), 404, 'not_found');
	sing(app, theo.id, 'm2');
	const going = app.nights.currentNight(app.activeRoomId, app.now())!;
	await refused(await night(theo.p, going), 404, 'not_found');
	await data(await history(theo.p, {}));
	await refused(await night(theo.p, id), 404, 'not_found');
});

// GET /api/me/nights/tonight

test('Tonight’s room is byte-for-byte the recap delta (D-17), and mine is yours in the order sung', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const maya = guest(app, 'Maya');
	sing(app, theo.id, 'm1', { cheers: 3 });
	sing(app, maya.id, 'm2', { cheers: 6, partner: theo.id });
	sing(app, theo.id, 'm3', { end: 'failed' });
	sing(app, theo.id, 'm3', { cheers: 2 });
	// The room channel's own pass, as a broadcast builds it (here = 3), then its `recap` delta.
	const pass = recapNow(app as never, 3);
	const sync: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: [], media: [], online: [], away: [] };
	const idle = {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	const facts = factsFor({
		roomId: app.activeRoomId,
		code: 'ABC123',
		viewer: theo.id,
		tvStatus: 'ok' as const,
		now: app.now(),
		cheers: EMPTY_CHEERS,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(0)
	});
	const before = buildRoomSnapshot(sync, idle, facts);
	const after = buildRoomSnapshot(sync, idle, { ...facts, recap: pass.recap, tonight: pass.mine });
	const delta = diffSnapshots(before, after).find((d) => d.type === 'recap') as { recap: unknown };

	const got = await data<TonightRecap>(await tonight(event('/api/me/nights/tonight', 'GET', theo.p)));
	expect(got.room).toEqual(delta.recap as never);
	expect(JSON.stringify(got.room)).toBe(JSON.stringify(delta.recap));
	// Sung order; the failed turn (D-11) is no performance; the duet names the other singer.
	expect(got.mine.map((m) => [m.songId, m.cheers, m.partner?.singerId])).toEqual([
		['m1', 3, undefined],
		['m2', 6, maya.id],
		['m3', 2, undefined]
	]);
	expect(got.mine[0]!.song).toEqual({
		id: 'm1',
		title: 'Fly Away',
		artist: 'Fly Away band',
		signColour: signColourOf('m1')
	});
});

test('Tonight after End the night’s Undo is live again, and not yet in the list', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	sing(app, theo.id, 'm1', { cheers: 2 });
	// Ended, then undone inside the minute: the night never closed.
	app.rooms.setEndedAt(app.activeRoomId, app.now());
	app.rooms.setEndedAt(app.activeRoomId, null);
	sing(app, theo.id, 'm2', { cheers: 1 });
	const got = await data<TonightRecap>(await tonight(event('/api/me/nights/tonight', 'GET', theo.p)));
	expect(got.room).toMatchObject({ songs: 2, cheers: 3 });
	expect((await data<MeNights>(await list(theo.p))).count).toBe(0);
});

// DELETE /api/me/session

test('Log out deletes this device’s row and encore_device only; the person and the singer session stay, no longer theirs', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	expect(app.people.devicesOf(theo.personId)).toHaveLength(1);
	expect(await data(await session(theo.p, {}))).toEqual({});
	expect(app.people.devicesOf(theo.personId)).toHaveLength(0);
	expect(theo.p.values.has(DEVICE_COOKIE)).toBe(false);
	expect(app.people.exists(theo.personId)).toBe(true);
	expect(app.singers.bySessionToken(theo.p.values.get(SESSION_COOKIE))?.id).toBe(theo.id);
	// G-37: the room's view (the socket's) no longer reads this phone as kept, so a reload shows no Log out row.
	expect(app.singers.byId(theo.id)?.personId).toBeNull();
	expect(accountOf(app as never, theo.id)).toBeUndefined();
});

// DELETE /api/me/history

test('Delete history: { deleted } nights; ended nights’ rows go, emptied nights go, tonight stays until it ends', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	const maya = guest(app, 'Maya');
	sing(app, theo.id, 'm1');
	nextNight(app);
	sing(app, theo.id, 'm2');
	sing(app, maya.id, 'm3');
	nextNight(app);
	// Tonight: Theo sings once more.
	sing(app, theo.id, 'm1', { cheers: 5 });
	const shelf = () => app.nights.lastNightSongs(theo.personId, app.nights.currentNight(app.activeRoomId, app.now()));
	expect(shelf()).toEqual(['m2']);
	const recapBefore = recapNow(app as never).recap;
	const owner = { singerId: theo.id, personId: theo.personId };
	const playlist = app.playlists.create(owner, 'Belters', app.now());

	expect(await data(await history(theo.p, {}))).toEqual({ deleted: 2 });
	const mine = app.db
		.select()
		.from(performances)
		.all()
		.filter((r) => r.singerId === theo.id);
	expect(mine.map((r) => r.mediaId)).toEqual(['m1']);
	// The night only Theo sang in is gone; the one Maya sang in stays with her row.
	expect(app.db.select().from(nights).all()).toHaveLength(2);
	expect(shelf()).toEqual([]);
	// The room's live recap does not move under everyone else.
	expect(recapNow(app as never).recap).toEqual(recapBefore);
	expect(app.playlists.get(owner, playlist.id)).not.toBeNull();

	// When tonight ends, its rows are discarded instead of saved.
	app.nights.close(app.activeRoomId, app.now());
	expect(
		app.db
			.select()
			.from(performances)
			.all()
			.filter((r) => r.singerId === theo.id)
	).toEqual([]);
	expect((await data<MeNights>(await list(theo.p))).count).toBe(0);
});

const theosRows = (app: App) =>
	app.db
		.select()
		.from(performances)
		.all()
		.filter((r) => r.singerId !== null && r.mediaId === 'm1');

test('#2481: a restart between Delete history and the night’s end still drops tonight’s rows (End the night)', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	sing(app, theo.id, 'm1');
	expect(await data(await history(theo.p, {}))).toEqual({ deleted: 0 });
	expect(theosRows(app)).toHaveLength(1);
	// The server restarts: a fresh night log reads the pending drop back, and End the night applies it.
	const booted = new NightLog(app.db);
	booted.close(app.activeRoomId, app.now());
	expect(theosRows(app)).toEqual([]);
});

test('#2481: a night that ended while the server was down is dropped at boot', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	sing(app, theo.id, 'm1');
	expect(await data(await history(theo.p, {}))).toEqual({ deleted: 0 });
	// Down past the night's end, then booted: the boot settle drops it, with no read needed first.
	nextNight(app);
	new NightLog(app.db).settlePending(app.now());
	expect(theosRows(app)).toEqual([]);
});

/** A restart: the app's night log is rebuilt from the database, as at boot. */
const restart = (app: App) => void (app.nights = new NightLog(app.db));

test('#2486: after a restart, End the night’s close still holds: the next turn inside 6 h starts a new night', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	sing(app, theo.id, 'm1');
	const closed = app.nights.currentNight(app.activeRoomId, app.clock);
	app.nights.close(app.activeRoomId, app.clock);
	restart(app);
	expect(app.nights.closedAt(app.activeRoomId)).toBe(app.clock);
	expect(app.nights.currentNight(app.activeRoomId, app.clock + 60_000)).toBeNull();
	app.clock += 60_000;
	sing(app, theo.id, 'm2');
	expect(app.nights.currentNight(app.activeRoomId, app.clock)).not.toBe(closed);
});

test('#2486: after a restart, Leave still answers 410 room_ended for a singer of the closed night', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	sing(app, theo.id, 'm1');
	app.nights.close(app.activeRoomId, app.clock);
	restart(app);
	await refused(await leave(event('/api/room/leave', 'POST', theo.p, {})), 410, 'room_ended');
});

test('#2486: End the night stops the night’s very first song: the close is stored with the row, and survives a restart', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	// No night row yet: the first song is on stage when the night is ended.
	const startedAt = app.clock;
	const closeAt = startedAt + 100_000;
	app.nights.close(app.activeRoomId, closeAt);
	const rows = () =>
		app.db
			.select()
			.from(nights)
			.all()
			.map((n) => ({ startedAt: n.startedAt, closedAt: n.closedAt }));
	// The close writes the songless night's row (D-39's cold /ended).
	expect(rows()).toEqual([{ startedAt: closeAt, closedAt: closeAt }]);
	// The song's row is written just after the close (recordTurn defers it), and joins that night from its start.
	sing(app, theo.id, 'm1', { playMs: 100_001 });
	expect(rows()).toEqual([{ startedAt, closedAt: closeAt }]);
	restart(app);
	expect(app.nights.closedAt(app.activeRoomId)).toBe(closeAt);
	await refused(await leave(event('/api/room/leave', 'POST', theo.p, {})), 410, 'room_ended');
});

test('#2486: after a restart, the turn End the night stopped, written after the close, is dropped at boot', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	// Maya sang too, so the night itself stays when Theo's rows go.
	sing(app, guest(app, 'Maya').id, 'm2');
	sing(app, theo.id, 'm1');
	expect(await data(await history(theo.p, {}))).toEqual({ deleted: 0 });
	const closeAt = app.clock;
	app.nights.close(app.activeRoomId, closeAt);
	expect(theosRows(app)).toEqual([]);
	// The song on stage started before the close; its row is written just after it (recordTurn defers the write).
	app.clock = closeAt - 100_000;
	sing(app, theo.id, 'm1', { playMs: 100_001 });
	expect(theosRows(app)).toHaveLength(1);
	// The server restarts inside the 6 h gap: the boot settle still sees the night as ended, and drops it.
	restart(app);
	app.nights.settlePending(app.clock);
	expect(theosRows(app)).toEqual([]);
});

// Each row's auth, one contract test per refused role.

test('every endpoint is 401 not_joined with no singer session, or a forged one', async () => {
	installApp();
	for (const p of [phone(), phone({ [SESSION_COOKIE]: 'forged' })]) {
		await refused(await list(p), 401, 'not_joined');
		await refused(await night(p, 'x'), 401, 'not_joined');
		await refused(await tonight(event('/api/me/nights/tonight', 'GET', p)), 401, 'not_joined');
		await refused(await keep(p, { keep: false }), 401, 'not_joined');
		await refused(await session(p, {}), 401, 'not_joined');
		await refused(await history(p, {}), 401, 'not_joined');
	}
	await refused(await leave(event('/api/room/leave', 'POST', phone(), {})), 401, 'not_joined');
});

test('Log out and Delete history are 403 forbidden without a device cookie for this person', async () => {
	const app = installApp();
	const gus = guest(app, 'Gus');
	await refused(await session(gus.p, {}), 403, 'forbidden');
	await refused(await history(gus.p, {}), 403, 'forbidden');
	// A device cookie for someone else is not this person's.
	const ana = await kept(app, 'Ana');
	const mixed = phone({
		[SESSION_COOKIE]: gus.p.values.get(SESSION_COOKIE)!,
		[DEVICE_COOKIE]: ana.p.values.get(DEVICE_COOKIE)!
	});
	await refused(await session(mixed, {}), 403, 'forbidden');
	await refused(await history(mixed, {}), 403, 'forbidden');
	expect(app.people.devicesOf(ana.personId)).toHaveLength(1);
});

test('Log out and Delete history refuse a body that is not {} with 400 bad_request', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	for (const body of [{ all: true }, [], '{x']) {
		await refused(await session(theo.p, body), 400, 'bad_request');
		await refused(await history(theo.p, body), 400, 'bad_request');
	}
	expect(app.people.devicesOf(theo.personId)).toHaveLength(1);
	// No body at all is `{}`.
	expect(await data(await history(theo.p))).toEqual({ deleted: 0 });
});

test('429 rate_limited past 10 writes a minute per person across these endpoints, with Retry-After', async () => {
	const app = installApp();
	const theo = await kept(app, 'Theo');
	for (let i = 0; i < 5; i++) await data(await keep(theo.p, { keep: i % 2 === 0 }));
	// Keep me was the tenth (#5036).
	for (let i = 0; i < 4; i++) await data(await history(theo.p, {}));
	const limited = await keep(theo.p, { keep: true });
	await refused(limited, 429, 'rate_limited');
	expect(limited.headers.get('retry-after')).toBe('6');
	await refused(await leave(event('/api/room/leave', 'POST', theo.p, {})), 429, 'rate_limited');
	// Another person is unaffected.
	expect((await keep(guest(app, 'Maya').p, { keep: true })).status).toBe(200);
	// Reads are not writes.
	expect((await list(theo.p)).status).toBe(200);
});

test('500 internal, retryable, when anything else fails', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	Object.assign(app.nights, {
		historyOf: () => {
			throw new Error('disk');
		}
	});
	const res = await list(theo.p);
	expect(res.status).toBe(500);
	expect(await res.json()).toEqual({ ok: false, code: 'internal', retryable: true });
});
