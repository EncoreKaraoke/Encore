// The dev fixture door (D-32): `POST /api/dev/fixture` and the `?at=` / `?state=` loader on every page. Only a
// build made with ENCORE_FIXTURES=1 contains this module (hooks.server.ts); at run time it also needs
// ENCORE_FIXTURES=1 and a loopback caller. It opens no socket of its own: it answers on the server's listener.

import { json, type RequestEvent } from '@sveltejs/kit';
import { SEE_ALL_SHELVES, type ApiError, type ApiOk, type ErrorCode, type SeeAllShelfId } from '$lib/contract';
import { getApp } from '$lib/server/app';
import {
	buildFixture,
	fixtureLyricDoc,
	fixtureMeHasTurn,
	parseFixtureRequest,
	reactionBursts,
	type FixtureRoom
} from './fixtures';
import { tvLyricsUrl } from '$lib/server/tv/tv-snapshot';
import { markFixtureTurn } from '$lib/server/fixture-turn';
import { markFixtureSongs } from '$lib/server/fixture-songs';
import { markFixturePeople } from '$lib/server/fixture-people';
import { isOverrideKey } from './fixture-registry';
import {
	markFixtureEnded,
	markFixtureFault,
	markFixtureHold,
	markFixtureLate,
	markFixtureWaking
} from '$lib/server/fixture-fault';
import { markFixtureRemoved } from '$lib/server/fixture-removed';
import { markFixtureReturning } from '$lib/server/fixture-returning';
import { markFixtureTv, type FixtureTv } from '$lib/server/fixture-tv';
import type { RoomSnapshot } from '$lib/contract/state';
import type { ScreenInvite } from '$lib/contract/screens';
import { canRoom } from '$lib/contract/roles';
import { roomGateRefusal } from '$lib/server/rooms/room-gate';
import type { MeNights, NightRecap, TonightRecap } from '$lib/contract/nights';
import { joinedSingerId } from '$lib/server/host-gate';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { fixturesOn, isLoopbackAddress, isLoopbackHost } from '$lib/server/loopback';
import {
	answerLibrary,
	fixtureSongDetail,
	fixtureCratePage,
	fixtureHistory,
	fixtureShelfPage,
	fixtureShelves,
	fixtureSongs as librarySongs,
	fixtureSurprise
} from './fixture-library';
import { isPhase } from '$lib/server/crates/service';
import { answerJoin, fixtureJoinRead } from './fixture-join';
import { answerLibraryDetail, answerMetrics, fixtureJobsOn } from './fixture-metrics';
import { fixtureMeNights, fixtureNightRecap, fixtureNightsPath, fixtureTonight } from './fixture-nights';
import {
	fixtureAddAllPreview,
	fixtureCrates,
	fixtureListsPath,
	fixturePlaylist,
	fixturePlaylists
} from './fixture-lists';
import { readFail, readOk, type Read, type ReadEvent, type ReadKey } from '$lib/server/reads/result';

const ADD_ALL_PREVIEW = /^\/api\/me\/playlists\/([^/]+)\/add-all\/preview$/;

export const FIXTURE_PATH = '/api/dev/fixture';
const SETTINGS_PATH = '/api/room/settings';
const INVITE_PATH = '/api/room/screens/invite';

/** C-09 (app.js): the prototype's screen code and typed address for the served room's next screen; refused as the
 *  real route's `screens` gate refuses it when the room's host locks Screens for the served `me`. */
export function fixtureInvite(s: FixtureRoom['snapshot'], now: number): Response {
	const host = s.room.host;
	if (host && canRoom({ singerId: s.me?.singerId ?? '' }, { host }, 'screens', now) !== 'yes')
		return roomGateRefusal({ ok: false, code: 'locked', host });
	const url = `http://encore.local/${String(s.room.code)}/tv`;
	const data: ScreenInvite = { code: 'TV-2', url, expiresAt: new Date(now + 10 * 60_000).toISOString() };
	return json({ ok: true, data } satisfies ApiOk<ScreenInvite>);
}

const EPOCH = crypto.randomUUID();
let rev = 0;
let current: FixtureRoom | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;

/** The room the last load made, for tests and the later D-items that serve it. */
export const currentFixture = (): FixtureRoom | null => current;

/** A caller on this machine, asking by this machine's name. The Host check stops DNS rebinding: a page on another
 *  name that resolves to 127.0.0.1 sends its own Host. */
const localCaller = (event: Pick<RequestEvent, 'getClientAddress' | 'url'>): boolean =>
	isLoopbackAddress(event.getClientAddress()) && isLoopbackHost(event.url.hostname);

const refuse = (status: number, code: ErrorCode, detail?: Record<string, string>) =>
	json({ ok: false, code, retryable: false, ...(detail ? { detail } : {}) } satisfies ApiError, { status });

/** #5184: `POST /api/dev/hold-end` from a joined phone. Its phones don't hear the night end (no `room.ended`, no
 *  `ended` in a snapshot) until its next API write, which reaches the route as usual. */
export const HOLD_END_PATH = '/api/dev/hold-end';

/** Answers the hold, or lets it go on this session's write. Null lets the request go on as normal. */
function holdEnd(event: RequestEvent): Response | null {
	const { url, request } = event;
	const unsafe = request.method !== 'GET' && request.method !== 'HEAD';
	if (url.pathname === HOLD_END_PATH) {
		if (!fixturesOn() || !unsafe) return refuse(404, 'not_found');
		if (!localCaller(event)) return refuse(403, 'forbidden');
		const singerId = joinedSingerId(event.cookies);
		if (!singerId) return refuse(401, 'not_joined');
		getApp().holdEnd?.(singerId, true);
		return json({ ok: true, data: {} } satisfies ApiOk<object>);
	}
	// The session's own token, not joinedSinger: a seat from before the close is just the phone the hold is for.
	const token =
		unsafe && url.pathname.startsWith('/api/') && fixturesOn() ? event.cookies?.get(SESSION_COOKIE) : undefined;
	if (token) {
		const me = getApp().singers.bySessionToken(token);
		if (me) getApp().holdEnd?.(me.id, false);
	}
	return null;
}

/** Answers the fixture endpoint, or loads a page's `?at=`; null lets the request go on as normal. */
export async function handleFixture(event: RequestEvent): Promise<Response | null> {
	const held = holdEnd(event);
	if (held) return held;
	const { url, request } = event;
	const endpoint = url.pathname === FIXTURE_PATH;
	const q = url.searchParams;
	// T-04: the served fixture's turn on stage reads its lyrics here, as the TV reads a real turn's (D-47).
	const now = current?.snapshot.now;
	if (now && request.method === 'GET' && url.pathname === tvLyricsUrl(now.turnId) && fixturesOn() && localCaller(event))
		return json(fixtureLyricDoc(now, current?.lineTimed));
	// A-23 and A-24 (#2099): a core started with ENCORE_FIXTURE_JOBS=1 answers the admin's metrics reads from the
	// prototype's job log, at the served room's moment (theo with none); the admin's session is still checked. A-12's
	// song read takes its made-with line from the same log.
	if (request.method === 'GET' && fixturesOn() && fixtureJobsOn() && localCaller(event)) {
		const at = current?.at ?? 'theo';
		const answer = answerMetrics(at, url, event, getApp().now()) ?? (await answerLibraryDetail(at, url, event));
		if (answer) return answer;
	}
	// G-10-AT-09 `?state=report-fail`: a lyrics report fails, as a box that couldn't keep it would.
	if (
		current?.reportFails &&
		request.method === 'POST' &&
		/^\/api\/songs\/[^/]+\/lyrics-report$/.test(url.pathname) &&
		fixturesOn() &&
		localCaller(event)
	)
		return json({ ok: false, code: 'internal', retryable: true } satisfies ApiError, { status: 500 });
	// #3020: a served room's joined phone reads the prototype's library (See all, search, the surprise). A room that
	// holds loads (S-04) leaves them to the routes' own hold; no join, and the route's 401 answers as usual.
	if (current && !current.holdLoads && request.method === 'GET' && fixturesOn() && localCaller(event)) {
		const answer = answerLibrary(current, url);
		if (answer && joinedSingerId(event.cookies)) return answer;
	}
	// G-01, S-11: a served room's own code previews that room, for a phone not in yet; `join-full` refuses the join.
	if (current && !current.holdLoads && fixturesOn() && localCaller(event)) {
		const answer = answerJoin(current, request.method, url);
		if (answer) return answer;
	}
	// C-09: a served room's Add a screen shows the prototype's invite, not the box's own.
	if (
		current &&
		request.method === 'POST' &&
		url.pathname === INVITE_PATH &&
		fixturesOn() &&
		localCaller(event) &&
		joinedSingerId(event.cookies)
	)
		return fixtureInvite(current.snapshot, getApp().now());
	// G-33 / G-34 (#2960): a served room's joined phone reads the prototype's kept nights and the room's own tonight, not
	// the database's. A room that holds loads (S-04) leaves them to the route's own hold; no join, and the route's 401 answers as usual.
	const nights = request.method === 'GET' ? fixtureNightsPath(url.pathname) : null;
	if (nights && current && !current.holdLoads && fixturesOn() && localCaller(event) && joinedSingerId(event.cookies)) {
		if ('list' in nights) return json({ ok: true, data: fixtureMeNights(current.noNights) } satisfies ApiOk<MeNights>);
		if ('tonight' in nights)
			return json({ ok: true, data: fixtureTonight(current.snapshot) } satisfies ApiOk<TonightRecap>);
		const recap = fixtureNightRecap(nights.id);
		return recap ? json({ ok: true, data: recap } satisfies ApiOk<NightRecap>) : refuse(404, 'not_found');
	}
	// C-02 §2 `savefail=1`: the room's settings saves fail while this room is served, as a refused save would.
	if (
		current?.saveFails &&
		request.method === 'PUT' &&
		url.pathname === SETTINGS_PATH &&
		fixturesOn() &&
		localCaller(event)
	)
		return json({ ok: false, code: 'internal', retryable: true } satisfies ApiError, { status: 500 });
	// #3021: a served room's joined phone reads the prototype's playlist, not the database's (the lists and crates are
	// reads, `fixtureRead`). A room that holds loads (S-04) leaves it to the route's own hold; no join, and the route's
	// 401 answers as usual.
	const lists = request.method === 'GET' ? fixtureListsPath(url.pathname) : null;
	if (
		lists?.kind === 'playlists' &&
		lists.id !== null &&
		current &&
		!current.holdLoads &&
		fixturesOn() &&
		localCaller(event) &&
		joinedSingerId(event.cookies)
	) {
		const data = fixturePlaylist(current, lists.id);
		// An id that isn't one of them is the route's 404.
		if (data === null) return refuse(404, 'not_found');
		return json({ ok: true, data } satisfies ApiOk<unknown>);
	}
	// G-16: Add all's count of one of those lists, a read though it posts. The add itself goes to the route.
	const counted = request.method === 'POST' ? ADD_ALL_PREVIEW.exec(url.pathname)?.[1] : undefined;
	if (counted && current && fixturesOn() && localCaller(event) && joinedSingerId(event.cookies)) {
		const data = fixtureAddAllPreview(current, fixtureListsPath(`/api/me/playlists/${counted}`)!.id!);
		return data ? json({ ok: true, data } satisfies ApiOk<unknown>) : refuse(404, 'not_found');
	}
	if (!endpoint && !(request.method === 'GET' && (q.has('at') || q.has('state')))) {
		// S-04: a served `?state=loading` room keeps every page's lists on the way, later navigations included.
		if (request.method === 'GET' && current?.holdLoads && fixturesOn() && localCaller(event))
			markFixtureHold(event.locals);
		return null;
	}
	if (!fixturesOn()) return endpoint ? refuse(404, 'not_found') : null;
	if (!localCaller(event)) return endpoint ? refuse(403, 'forbidden') : null;
	// `?state=error` alone (S-02-AT-08's `/join/PINE42?state=error`) fails the page and loads no room; `?state=loading`
	// alone holds this page's lists.
	if (!endpoint && !q.has('at')) {
		const states = q.getAll('state').flatMap((s) => s.split(','));
		if (states.includes('error')) markFixtureFault(event.locals);
		if (states.includes('loading')) markFixtureHold(event.locals);
		if (states.includes('waking')) markFixtureWaking(event.locals);
		return null;
	}

	let parsed;
	if (endpoint) {
		if (request.method !== 'POST') return refuse(404, 'not_found');
		const body: unknown = await request.json().catch(() => null);
		const isObject = body !== null && typeof body === 'object' && !Array.isArray(body);
		const b = (isObject ? body : {}) as Record<string, unknown>;
		parsed = parseFixtureRequest(b.at, b.state, b.overrides);
	} else {
		const overrides = Object.fromEntries([...q].filter(([k]) => isOverrideKey(k)));
		parsed = parseFixtureRequest(q.get('at'), q.get('state') ?? undefined, overrides);
	}
	if (!parsed.ok) return refuse(400, 'bad_request', { field: parsed.field });
	if (!endpoint && parsed.value.states.includes('error')) markFixtureFault(event.locals);
	if (!endpoint && parsed.value.states.includes('returning')) markFixtureReturning(event.locals);
	if (!endpoint && parsed.value.states.includes('waking')) markFixtureWaking(event.locals);
	if (!endpoint && parsed.value.states.includes('late')) markFixtureLate(event.locals);

	const clock = parsed.value.overrides.clock;
	const room = buildFixture(parsed.value, clock ? Number(clock) : Date.now());
	if (!endpoint && room.removed) markFixtureRemoved(event.locals, room.removed);
	if (!endpoint && room.ended) markFixtureEnded(event.locals, room.ended);
	// G-24's after-song cold load keeps `/turn` too, with the song gone.
	if (!endpoint && (fixtureMeHasTurn(room.snapshot) || room.afterSong)) markFixtureTurn(event.locals);
	// The room's songs and its library's (G-10's sheet opens over any of them, as the prototype's `#sheet/…`).
	if (!endpoint)
		markFixtureSongs(event.locals, [
			...room.snapshot.songs.map((x) => x.id),
			...librarySongs(room.at).map((x) => x.id)
		]);
	if (!endpoint)
		markFixturePeople(
			event.locals,
			room.snapshot.people.map((p) => p.singerId)
		);
	// A page's own data refetch (an `invalidate`, e.g. Discover's on a phase change) reads the room the door holds: only a
	// page load or the endpoint loads one, or a phone's refetch sends the TV its moment without the state just loaded.
	if (endpoint || !event.isDataRequest) load(room);
	// The new TV's page paints this room first (#2587).
	if (!endpoint) markFixtureTv(event.locals, tvFrame(room));
	if (!endpoint && room.holdLoads) markFixtureHold(event.locals);
	// The epoch lets a test tell the fixture's snapshot from the real room's, whose revs count on their own.
	return endpoint ? json({ ok: true, rev, data: { epoch: EPOCH } } satisfies ApiOk<{ epoch: string }>) : null;
}

/** #3021 / #5577: a served room's joined phone reads the prototype's lists, not the database's. A room that holds loads
 *  (S-04) leaves them to the page's own hold; no join, and the read's own 401 answers as usual. Null: not ours. */
export function fixtureRead(event: ReadEvent, key: ReadKey): Read<unknown> | null {
	// G-05 §5 `?state=ideas-error`: Discover's shelves fail while this room is served, as a broken shelf source would.
	if (key.kind === 'shelves' && current?.shelvesFail && fixturesOn() && localCaller(event))
		return readFail(500, 'internal', true);
	if (!current || current.holdLoads || !fixturesOn() || !localCaller(event)) return null;
	// G-01, S-11: a served room's own code previews that room, for a phone not in yet.
	if (key.kind === 'join') return fixtureJoinRead(current, key.code);
	if (!joinedSingerId(event.cookies)) return null;
	if (key.kind === 'playlists') return readOk(fixturePlaylists(current, key.songId));
	if (key.kind === 'history') return readOk(fixtureHistory(current.at));
	// G-15: a library song's detail; any other id goes to the route.
	if (key.kind === 'song') {
		const detail = /^[a-z0-9-]+$/.test(key.id) ? fixtureSongDetail(current, key.id) : null;
		return detail && readOk(detail);
	}
	if (key.kind === 'shelf') {
		// An id the door's path never matched goes to the route, as before.
		if (!/^[a-z-]+$/.test(key.id)) return null;
		if (!(SEE_ALL_SHELVES as readonly string[]).includes(key.id)) return readFail(404, 'not_found');
		const page = fixtureShelfPage(current.at, key.id as SeeAllShelfId, key.cursor, key.f, current.sungTonight);
		return page === 'bad_request' ? readFail(400, 'bad_request') : readOk(page);
	}
	if (key.kind === 'surprise') {
		if (key.seed !== null && !/^(\d{1,10}|[a-z0-9-]{1,64})$/.test(key.seed)) return readFail(400, 'bad_request');
		// `surprise-empty` (G-11-AT-07): too few qualify.
		if (current.surpriseEmpty) return readOk({ song: null });
		return readOk({ song: fixtureSurprise(current.at, current.snapshot, current.sungTonight, key.not, key.seed) });
	}
	if (key.kind === 'shelves') {
		if (key.phase !== null && !isPhase(key.phase)) return readFail(400, 'bad_request');
		return readOk(fixtureShelves(current, key.phase));
	}
	// A list's refused `for=` is the route's 400; a crate that isn't one of them, its 404.
	if (key.kind === 'crate') {
		const crate = fixtureCratePage(current, key.id);
		return crate ? readOk(crate) : readFail(404, 'not_found');
	}
	const data = fixtureCrates(current, key.query);
	return data === null ? readFail(400, 'bad_request') : readOk(data);
}

/** The loaded room as the hub serves it: a phone reads the snapshot, a TV the `TvSnapshot` built from it. */
const tvFrame = (room: FixtureRoom): FixtureTv => ({
	epoch: EPOCH,
	rev,
	// The moment's partial `room` passes as the wire's (see FixtureSnapshot), as it always has to phones.
	room: room.snapshot as unknown as RoomSnapshot,
	facts: room.tv
});

/** Holds the room and sends its snapshot to every socket of the served room, each as its channel reads it. */
function load(room: FixtureRoom): void {
	current = room;
	rev += 1;
	if (ticker) clearInterval(ticker);
	ticker = null;
	getApp().publishFixture?.(tvFrame(room));
	if (!getApp().publishFixtureCheers || !room.reactionsPerSec) return;
	ticker = setInterval(() => {
		const recent = reactionBursts(room.snapshot, room.reactionsPerSec, Date.now());
		rev += 1;
		getApp().publishFixtureCheers?.(EPOCH, rev, { ...room.snapshot.cheers, recent: recent.slice(-8) });
	}, 1000);
	ticker.unref?.();
}
