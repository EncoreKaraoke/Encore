// One Bun process serves both SvelteKit and the realtime WS hub — no network hop, one in-process
// authoritative state. See docs/SERVER.md#authority-and-the-hub.

// Imports below MUST stay relative: `$lib` resolves only via the gitignored .svelte-kit/tsconfig.json,
// which the runtime image never copies — an alias here type-checks locally but fails in the container.
import {
	graceMsOf,
	roomTvTopic,
	TV_FULL_CLOSE_CODE,
	TV_REMOVED_CLOSE_CODE,
	TV_RESCREEN_CLOSE_CODE,
	type TvShow,
	type ClientEvent,
	type ServerEvent,
	type WorkerMessage,
	type WorkerCommand
} from './src/lib/contract';
import { ADMIN_REFUSED_CLOSE_CODE, parseClientFrame, type ServerFrame } from './src/lib/contract/socket';
import { handleQueueCommand, syncEvent, type HubDeps } from './src/lib/server/realtime/hub';
import { DeltaRing, SnapshotPacer, type Logged } from './src/lib/server/realtime/ring';
import {
	handlePlayerCommand,
	handleTelemetry,
	onTvHello,
	reconcileOnReady,
	nowPlayingEvent
} from './src/lib/server/realtime/player';
import { validateWorkerMessage } from './src/lib/server/jobs/worker-hub';
import { releaseWorkerSocket } from './src/lib/server/jobs/worker-sockets';
import {
	resolveWorkerToken,
	workerTokenFile,
	workerTokenMatches,
	workerTokenProblem
} from './src/lib/server/jobs/worker-token';
import { IN_CONTAINER } from './src/lib/server/in-container';
import { stateDirProblems } from './src/lib/server/state-dirs';
import { getApp, setPublish, buildHubDeps } from './src/lib/server/app';
import { readSessionToken } from './src/lib/server/singers/repository';
import { can } from './src/lib/server/capabilities';
import { isForeignRoom, subscribeTopicFor, broadcastTopicFor, tvTopicFor } from './src/lib/server/realtime/room-scope';
import { createReactionLimiter, handleReaction } from './src/lib/server/realtime/reactions';
import { clockFrame, pongFrame, serverNow } from './src/lib/server/realtime/tv-clock';
import { tvRoomId } from './src/lib/server/rooms/tv-room';
import { TvSeats, tvIdOf, readTvScreen, type SeatNotice } from './src/lib/server/rooms/tv-seat';
import { TvScreens, parseTvShow } from './src/lib/server/rooms/tv-screens';
import { SingerSockets } from './src/lib/server/realtime/singer-sockets';
import { fanOut, hiddenFrom, redactFor } from './src/lib/server/realtime/surprise';
import { harnessHtml, phoneHtml } from './src/lib/server/dev-harness';
import { lanAddresses, machineNetwork, refreshDefaultRoute, startupAddress } from './src/lib/server/public-origin';
import { fromOurOrigin } from './src/lib/server/http/same-origin';
import { refuseForeignHost, requestUrl, unreadableHost } from './src/lib/server/http/allowed-host';
import { adminTokenProblem, readHostToken } from './src/lib/server/host-key';
import { hostByTokens, readDeviceToken } from './src/lib/server/host-check';
import { instanceId, serverName, startDiscovery } from './src/lib/server/discovery';
import { startMdns } from './src/lib/server/mdns';
import { dataDir } from './src/lib/server/db/index';
import pkg from './package.json';

/** The /harness pages are a manual debugging tool, not a feature. Read once so the routes below cannot
 *  disagree with the banner about whether they are mounted. */
const DEV_HARNESS = process.env.ENCORE_DEV_HARNESS === '1';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';

// A role=worker upgrade must present a matching `token` query param or get 401 — otherwise any LAN device
// could register as a worker and fabricate job completions. Unset, core makes one in a file the worker reads.
const workerToken = resolveWorkerToken(process.env.ENCORE_WORKER_TOKEN, workerTokenFile(), IN_CONTAINER);
const WORKER_TOKEN = workerToken.token;

// Refused before anything boots: a short fixed key or worker token is one a LAN device could guess.
const refusals = [
	adminTokenProblem(process.env.ENCORE_ADMIN_TOKEN),
	workerTokenProblem(process.env.ENCORE_WORKER_TOKEN),
	// A data or media folder this uid cannot write, named with the fix, rather than a bare SQLITE_CANTOPEN (#1438).
	...stateDirProblems(process.env, {
		uid: process.getuid?.() ?? -1,
		gid: process.getgid?.() ?? -1,
		inContainer: IN_CONTAINER
	})
].filter(Boolean);
for (const refusal of refusals) console.error(`[core] ${refusal}`);
if (refusals.length) process.exit(1);

// The SAME authoritative state instance the SvelteKit /api routes use.
const app = getApp();
const state = app.state;

// SocketData.roomId/singerId resolve at WS upgrade from the session cookie, NEVER a client claim; a
// worker, an unbound TV and a not-yet-joined phone carry neither.
// A TV also carries `tvId` (its screen, from the `encore_tv` cookie) and `tvKey` (this socket, for the seat).
type SocketData = {
	role: string;
	workerId?: string;
	singerId?: string;
	/** The cookie's token, re-checked at open: a Leave can land between the upgrade and the open. */
	sessionToken?: string;
	roomId?: string;
	tvId?: string;
	/** The TV page's storage id (`screen=`), which links a changed cookie to its old screen (tv-seat.ts). */
	tvScreen?: string;
	tvKey?: number;
	/** The socket's `encore_host` cookie, checked against the live host sessions at a `/tv`'s `tv:claim` and at a phone's
	 *  `for-room` op and `seek` (HubDeps.actorIsHost), and nowhere else. */
	hostToken?: string;
	/** The socket's device cookie, read with `hostToken` at the same frames, for a login with the admin flag. */
	deviceToken?: string;
	/** A `/tv`'s `?show=`, which seeds what a screen with no layout yet shows. */
	show?: TvShow | null;
	/** A `/tv` turned away at open (the room's screen cap), or a `role=admin`: its close has nothing to undo. */
	refused?: boolean;
	/** Paces this socket's snapshots (`hello`, `resync`). */
	pacer?: SnapshotPacer;
};
type WorkerSocket = import('bun').ServerWebSocket<SocketData>;
const workerSockets = new Map<string, WorkerSocket>();
// server.ts owns the transport: the WorkerHub calls app.toWorker(id, cmd).
app.toWorker = (workerId: string, cmd: WorkerCommand) => {
	workerSockets.get(workerId)?.send(JSON.stringify(cmd));
};

// Runs AFTER getApp()'s boot recovery has already reconciled. See docs/SERVER.md#the-attempt-ledger.
app.reaper.start();

// Dedupes resent client ops across reconnects, so a retry never double-applies.
const seenOps = new Set<string>();

// Every room broadcast, logged under one room-global rev for replay (D-01). See docs/SERVER.md#the-socket-protocol.
const ring = new DeltaRing<ServerEvent>();

// One bucket per singer for `room:react`, shared across that singer's sockets so a second tab buys no extra taps.
const reactionLimiter = createReactionLimiter(() => app.now());

// One TV per room: only the seat's socket may end the song or move the playhead. See src/lib/server/rooms/tv-seat.ts.
const tvSeats = new TvSeats({
	load: (roomId) => app.rooms.tvSeat(roomId),
	save: (roomId, holder) => app.rooms.setTvSeat(roomId, holder),
	now: () => app.now(),
	schedule: (ms, run) => setTimeout(run, ms).unref?.(),
	announce: (notices) => announceSeat(notices),
	midSong: () => state.playback.currentEntryId !== null,
	rescreen: (keys) => {
		for (const k of keys) tvSockets.get(k)?.close(TV_RESCREEN_CLOSE_CODE, 'this storage id is another screen');
	}
});
const tvSockets = new Map<number, import('bun').ServerWebSocket<SocketData>>();
let nextTvKey = 0;
function announceSeat(notices: SeatNotice[]): void {
	for (const n of notices) {
		const e = { type: 'tv:seat', mine: n.mine, tvOnline: n.tvOnline, next: n.next } satisfies ServerEvent;
		const ws = tvSockets.get(n.key);
		ws?.send(JSON.stringify(e));
		if (ws && n.mine) showEverythingOnSeat(ws.data.roomId!, n.key);
	}
}
/** A screen that takes the seat shows the whole stage from then on: the room's TV shows the whole night. */
function showEverythingOnSeat(roomId: string, key: number): void {
	const screenId = tvScreens.screenOf(roomId, key);
	if (!screenId || tvScreens.show(roomId, screenId) === 'everything') return;
	tvScreens.setShow(roomId, screenId, 'everything');
	announceShow(roomId, screenId);
}
/** Tells every socket of a screen what it shows (`tv:show`). */
function announceShow(roomId: string, screenId: string): void {
	const e = { type: 'tv:show', show: tvScreens.show(roomId, screenId) } satisfies ServerEvent;
	for (const k of tvScreens.socketsOf(roomId, screenId)) tvSockets.get(k)?.send(JSON.stringify(e));
}
// Every /tv open in a room, for the host's Screens page (src/lib/server/rooms/tv-screens.ts).
const tvScreens = new TvScreens(() => app.now());
// The seat's last `tv:audio`, kept with the socket it came from so a new TV reads as unknown until it says.
let seatAudio: { key: number; audio: 'ok' | 'locked' } | null = null;
app.screens = {
	audio: () => {
		const key = tvSeats.holderKey(app.activeRoomId);
		return seatAudio && seatAudio.key === key ? seatAudio.audio : null;
	},
	chime: () => {
		const key = tvSeats.holderKey(app.activeRoomId);
		const tv = key === null ? undefined : tvSockets.get(key);
		if (!tv) return 'no-tv';
		// Never over a singer: the test sound is for before the party, or between songs.
		if (state.playback.currentEntryId !== null) return 'mid-song';
		tv.send(JSON.stringify({ type: 'tv:chime' } satisfies ServerEvent));
		return 'ok';
	},
	list: () => {
		const r = app.activeRoomId;
		return tvScreens.list(r, tvSeats.holderKey(r), tvSeats.roomTv(r), tvSeats.replaced(r));
	},
	midSong: () => state.playback.currentEntryId !== null,
	rename: (id, name) => tvScreens.rename(app.activeRoomId, id, name),
	remove: (id) => {
		const keys = tvScreens.socketsOf(app.activeRoomId, id);
		if (!keys.length) return 'unknown';
		if (id === tvSeats.roomTv(app.activeRoomId)) return 'is-tv';
		// A screen standing in for the room's TV: the seat waits for that TV again before it closes.
		announceSeat(tvSeats.release(app.activeRoomId, id));
		tvScreens.forget(app.activeRoomId, id);
		for (const k of keys) tvSockets.get(k)?.close(TV_REMOVED_CLOSE_CODE, 'removed by the host');
		return 'ok';
	},
	makeTv: (id) => {
		const keys = tvScreens.socketsOf(app.activeRoomId, id);
		const key = keys.findLast((k) => tvSockets.get(k)?.data.tvId);
		if (!keys.length) return 'unknown';
		if (key === undefined) return 'no-cookie';
		if (app.screens!.midSong()) return 'mid-song';
		// The Screens page is host only, so this is the host's choice: the screen becomes the room's TV.
		announceSeat(tvSeats.claim(app.activeRoomId, key, true));
		return 'ok';
	},
	setShow: (id, show) => {
		const keys = tvScreens.socketsOf(app.activeRoomId, id);
		if (!keys.length) return 'unknown';
		if (keys.includes(tvSeats.holderKey(app.activeRoomId) ?? -1)) return 'is-tv';
		tvScreens.setShow(app.activeRoomId, id, show);
		announceShow(app.activeRoomId, id);
		return 'ok';
	}
};
// A Leave reaches every socket of the leaver, not just the tab that asked (src/lib/server/realtime/singer-sockets.ts).
const singerSockets = new SingerSockets<import('bun').ServerWebSocket<SocketData>>();
app.releaseSinger = (singerId) => singerSockets.release(singerId);

// Every phone and TV socket, so a frame naming a surprise song (#1463) can go to each as its viewer may see it.
const roomSockets = new Set<import('bun').ServerWebSocket<SocketData>>();
/** To one socket, as its viewer may see it: the only way a queue or song frame reaches a single client. */
function sendTo(ws: import('bun').ServerWebSocket<SocketData>, e: ServerEvent): void {
	for (const f of redactedFor(ws, e)) ws.send(JSON.stringify(f));
}
function redactedFor(ws: import('bun').ServerWebSocket<SocketData>, e: ServerEvent): ServerEvent[] {
	return redactFor(e, state.entries, ws.data.singerId, app.mediaById, app.surpriseHolds.live(app.now()));
}
const send = (ws: import('bun').ServerWebSocket<SocketData>, f: ServerFrame) => ws.send(JSON.stringify(f));
/** One logged delta as one frame, so a socket's revs stay contiguous even when its redacted copy is empty. */
const deltaFrame = (entry: Logged<ServerEvent>, d: ServerEvent[]): ServerFrame => ({
	t: 'delta',
	epoch: ring.epoch,
	from: entry.rev,
	rev: entry.rev,
	d
});
/** The whole room, as this socket's viewer may see it. */
function snapshotTo(ws: import('bun').ServerWebSocket<SocketData>, deps: HubDeps): void {
	const playback = { type: 'playback:state', state: state.playback, rev: state.rev } satisfies ServerEvent;
	const legacy = [syncEvent(state, deps), playback, nowPlayingEvent(deps)].flatMap((e) => redactedFor(ws, e));
	send(ws, { t: 'snapshot', epoch: ring.epoch, rev: ring.rev, room: { legacy } });
}

/** Is this socket THE room's TV (it holds the seat)? A copy is not, and nothing it sends moves the room. */
function seated(ws: import('bun').ServerWebSocket<SocketData>): boolean {
	return ws.data.tvKey !== undefined && tvSeats.holds(ws.data.roomId!, ws.data.tvKey);
}

// Guarded so WS still boots pre-build.
type SvelteHandler = (req: Request, server: import('bun').Server<SocketData>) => Response | Promise<Response>;
let svelteKitFetch: SvelteHandler | null = null;
try {
	// Generated, gitignored, untyped adapter output. @ts-expect-error not @ts-ignore, so it self-clears
	// once the adapter ships types.
	// @ts-expect-error — generated, untyped adapter output; shape asserted by the cast below
	const { getHandler } = (await import('./build/handler.js')) as { getHandler: () => { fetch: SvelteHandler } };
	svelteKitFetch = getHandler().fetch;
} catch {
	console.warn('[core] build/handler.js not found — run `bun run build`. Serving WS + /health only.');
}

// `here` holds a socket; `away` is in the room but unreachable, and is still counted.
let membership = { here: [] as string[], away: [] as string[] };

/** A singer holds a stake in the room while any entry of theirs is still waiting to be sung. */
function hasPendingSongs(singerId: string): boolean {
	return state.entries.some((e) => e.singerId === singerId && (e.status === 'queued' || e.status === 'playing'));
}

/** Driven by socket edges AND a timer, because "gone" is a function of elapsed time and no socket event
 *  announces it. Comparing against the last broadcast keeps a quiet room's sweep silent. */
function refreshMembership(): void {
	const next = app.presence.evaluate({
		now: app.now(),
		graceMs: graceMsOf(app.settings.getRoom(app.activeRoomId).presenceGraceMinutes),
		hasPendingSongs
	});
	const same = next.here.join() === membership.here.join() && next.away.join() === membership.away.join();
	membership = { here: next.here, away: next.away };
	if (!same) {
		// Published only to the served room's topic, so another party never sees this roster. A delta like any other (D-01).
		broadcast({ type: 'singer:presence', online: next.here, away: next.away });
	}
}

// A hook for the same reason app.toWorker is one: the SvelteKit route bundle shares the app INSTANCE via
// the Symbol.for('encore.app') global but not this module's scope, so a route (/api/leave) cannot reach
// `membership` or the function above. Anything that changes who is in the room without a socket edge has to
// say so, or the next hello reply is built from a cache that still lists them.
app.refreshMembership = refreshMembership;

// The grace clock starts when a singer's last pending song leaves the queue, so a queue change moves
// membership as surely as a socket closing. 20s balances timeliness against a per-tick scan.
const MEMBERSHIP_SWEEP_MS = 20_000;

const server = Bun.serve<SocketData>({
	port: PORT,
	hostname: HOST,
	idleTimeout: 30,

	async fetch(req, server) {
		const url = requestUrl(req);
		if (!url) return unreadableHost();
		// Before every route, SvelteKit's included, so a DNS-rebinding page reaches nothing.
		const foreign = refuseForeignHost(req, url);
		if (foreign) return foreign;

		if (url.pathname === '/ws') {
			const role = url.searchParams.get('role') ?? 'phone';
			// CORS does not cover a WebSocket, so a page on another site could otherwise open one with this phone's cookie.
			if (!fromOurOrigin(req, url)) return new Response('websocket from another site refused', { status: 403 });
			// role=worker carries dispatch authority: refuse with 401 rather than upgrading it.
			if (role === 'worker' && WORKER_TOKEN && !workerTokenMatches(url.searchParams.get('token'), WORKER_TOKEN)) {
				return new Response('unauthorized worker', { status: 401 });
			}
			// Resolved from the session cookie at upgrade, NEVER a client claim; no singerId is an anonymous
			// spectator. A TV binds via its join code instead. Mutations stay gated per command either way.
			// See docs/SERVER.md#sessions-and-cookies.
			const sessionToken = readSessionToken(req.headers.get('cookie'));
			app.people.seenOnSocket(req.headers.get('cookie'), app.now());
			const me = app.singers.bySessionToken(sessionToken);
			const roomId =
				role === 'tv'
					? tvRoomId(url.searchParams.get('room'), (code) => app.rooms.byCode(code), app.activeRoomId)
					: me?.roomId;
			const tvId = role === 'tv' ? tvIdOf(req.headers.get('cookie')) : undefined;
			const tvScreen = role === 'tv' ? readTvScreen(url.searchParams.get('screen')) : undefined;
			// Stored unverified, for `tv:claim` (#1249) and `for-room` (proposal 41) to check against the live host sessions
			// at that frame, so a lapsed or forged one unlocks nothing.
			const hostToken = readHostToken(req.headers.get('cookie'));
			const deviceToken = readDeviceToken(req.headers.get('cookie'));
			const show = role === 'tv' ? parseTvShow(url.searchParams.get('show')) : null;
			const data = { role, singerId: me?.id, sessionToken, roomId, tvId, tvScreen, hostToken, deviceToken, show };
			if (server.upgrade(req, { data }))
				return undefined as unknown as Response;
			return new Response('ws upgrade failed', { status: 400 });
		}
		if (url.pathname === '/health') {
			return Response.json({
				ok: true,
				runtime: `bun ${Bun.version}`,
				room: broadcastTopicFor(app.activeRoomId),
				rev: state.rev
			});
		}
		// Two iframes + live queue JSON, to eyeball cross-client sync. OPT-IN, and off by default on every box
		// including a dev one: it is an unauthenticated page that mints queue commands, so it is a tool you ask
		// for rather than a surface that happens to be there. `ENCORE_DEV_HARNESS=1 bun run start`.
		if (DEV_HARNESS) {
			if (url.pathname === '/harness') return new Response(harnessHtml(), { headers: { 'content-type': 'text/html' } });
			if (url.pathname === '/harness/phone')
				return new Response(phoneHtml(), { headers: { 'content-type': 'text/html' } });
		}

		if (svelteKitFetch) return svelteKitFetch(req, server);
		return new Response('Encore core up (WS + /health). Run `bun run build` for the UI.', {
			headers: { 'content-type': 'text/plain' }
		});
	},

	websocket: {
		open(ws) {
			// Workers are NOT room subscribers: they speak the dial-home protocol, not queue events.
			if (ws.data.role === 'worker') return;
			// No admin channel yet (D-45, ENC-API-092): refused before it hears anything.
			if (ws.data.role === 'admin') {
				ws.data.refused = true;
				ws.close(ADMIN_REFUSED_CLOSE_CODE, 'no admin channel');
				return;
			}
			ws.data.pacer = new SnapshotPacer(
				() => app.now(),
				(ms, run) => setTimeout(run, ms)
			);
			// One cookieless screen too many is turned away before it hears anything. A screen with a cookie never is
			// (tv-screens.ts `isFull`).
			const { role, roomId, tvId } = ws.data;
			if (role === 'tv' && roomId && tvScreens.isFull(roomId, tvId)) {
				ws.data.refused = true;
				ws.close(TV_FULL_CLOSE_CODE, 'this room has its fill of screens');
				return;
			}
			// A Leave that landed after the upgrade ended this token, so the socket opens as a spectator.
			singerSockets.bindAtOpen(ws, (token) => app.singers.bySessionToken(token));
			roomSockets.add(ws);
			// Own room topic only: isolation is between rooms, not against a viewer of the room this box
			// serves. An unscoped spectator defaults to the served room.
			ws.subscribe(subscribeTopicFor(ws.data.roomId, app.activeRoomId));
			// TVs ALSO hear the TV-only topic; a phone never subscribes to it, so it cannot receive `room:reacted`.
			const tvTopic = tvTopicFor(ws.data.role, ws.data.roomId, app.activeRoomId);
			if (tvTopic) ws.subscribe(tvTopic);
			if (ws.data.role === 'tv' && ws.data.roomId) {
				ws.data.tvKey = ++nextTvKey;
				tvSockets.set(ws.data.tvKey, ws);
				announceSeat(tvSeats.connect(ws.data.roomId, ws.data.tvKey, ws.data.tvId, ws.data.tvScreen));
				tvScreens.connect(ws.data.roomId, ws.data.tvKey, ws.data.tvId, ws.data.show);
				// The screen's layout, told on every connect. A screen opening into the seat shows the whole stage.
				if (seated(ws)) showEverythingOnSeat(ws.data.roomId, ws.data.tvKey);
				const screenId = tvScreens.screenOf(ws.data.roomId, ws.data.tvKey)!;
				const shown = { type: 'tv:show', show: tvScreens.show(ws.data.roomId, screenId) } satisfies ServerEvent;
				ws.send(JSON.stringify(shown));
			}
			// Announce only on the 0→1 transition, so a second tab does not spam an unchanged roster.
			if (ws.data.singerId && app.presence.connect(ws.data.singerId)) refreshMembership();
		},
		message(ws, raw) {
			// A separate message family, on role=worker sockets only.
			if (ws.data.role === 'worker') {
				let parsed: unknown;
				try {
					parsed = JSON.parse(String(raw));
				} catch {
					return;
				}
				// validateWorkerMessage MUST run before any field access: this family carries dispatch
				// authority and is reachable unauthenticated, so a malformed frame would throw out of here.
				if (validateWorkerMessage(parsed) !== null) return;
				const msg = parsed as WorkerMessage;
				// Remembered so disconnect can deregister and free its slots.
				if ('workerId' in msg && msg.workerId) {
					ws.data.workerId = msg.workerId;
					workerSockets.set(msg.workerId, ws);
				}
				app.workerHub.handle(msg);
				return;
			}

			if (ws.data.refused) return;
			let decoded: unknown;
			try {
				decoded = JSON.parse(String(raw));
			} catch {
				return;
			}
			// buildHubDeps (app.ts) wires every app-derived hook; only per-socket values are supplied here.
			const deps: HubDeps = buildHubDeps(app, {
				broadcast,
				actorSingerId: ws.data.singerId,
				actorHostToken: ws.data.hostToken,
				actorDeviceToken: ws.data.deviceToken,
				listOnline: () => membership.here,
				listAway: () => membership.away,
				seenOp: (id) => {
					if (seenOps.has(id)) return true;
					seenOps.add(id);
					if (seenOps.size > 4096) seenOps.delete(seenOps.values().next().value!);
					return false;
				},
				// NON-recording, for the validation-failure re-ack path: a rejected op must not enter the
				// ledger, or its own resend would falsely re-ack.
				hasOp: (id) => seenOps.has(id),
				// THE TV, not any copy: a copy's frames are dropped, so it could neither fail a song nor release a hold.
				tvConnected: () => tvSeats.hasLiveHolder(app.activeRoomId)
			});
			const sendToOrigin = (e: ServerEvent) => sendTo(ws, e);

			// Every frame mutates app.activeRoomId, so a socket scoped to a different room is dropped
			// outright. An unscoped spectator passes this gate but stays refused below.
			if (isForeignRoom(ws.data.roomId, app.activeRoomId)) return; // drop the frame, reply nothing
			// A reload's old page never talks again; another device that shares its storage id does.
			if (ws.data.tvKey !== undefined) announceSeat(tvSeats.heard(ws.data.roomId!, ws.data.tvKey));

			// The D-01 envelope (`t`), guarded before any field is read (API-02).
			if (decoded !== null && typeof decoded === 'object' && 't' in decoded) {
				const parsed = parseClientFrame(decoded);
				if (!parsed.ok) {
					if (parsed.opId) send(ws, { t: 'reject', opId: parsed.opId, code: 'bad_request' });
					return;
				}
				const frame = parsed.frame;
				// Every answer that costs a room goes through the pacer, and is worked out when it is sent.
				const pace = (answer: () => void) => ws.data.pacer!.request(answer);
				switch (frame.t) {
					case 'hello':
						pace(() => {
							const answer = ring.answer(frame.epoch, frame.rev);
							if (answer.kind === 'snapshot') snapshotTo(ws, deps);
							if (answer.kind === 'replay')
								for (const entry of answer.missed) send(ws, deltaFrame(entry, redactedFor(ws, entry.d)));
						});
						break;
					case 'resync':
						pace(() => snapshotTo(ws, deps));
						break;
					case 'hb':
						send(ws, { t: 'hb' });
						break;
					case 'cmd':
						// shortcut: no RoomOp is served yet; each lands with its D-item (ENC-API-020, 025, 030, 031).
						send(ws, { t: 'reject', opId: frame.opId, code: 'bad_request' });
						return;
				}
				// A hold whose fallback came with no TV to play it starts with this TV, from 0 (see player.ts). The seat
				// only: a copy must not start a song it cannot report on. On `hb` too, so a screen that took the seat
				// while connected still starts it.
				if (seated(ws)) onTvHello(deps);
				return;
			}
			if (decoded === null || typeof decoded !== 'object') return;
			const evt = decoded as ClientEvent;
			switch (evt.type) {
				case 'queue:command':
					handleQueueCommand(evt.command, deps, sendToOrigin);
					// reconcileOnReady owns the decision. Its tail emitNowPlaying fires exactly once per
					// command, so this call site must never also emit one.
					reconcileOnReady(deps);
					// A queue change can move membership exactly as a socket can (see AWAY_GRACE).
					refreshMembership();
					break;
				case 'player:command':
					// player:control requires only being IN the room; see src/lib/server/capabilities.ts.
					if (!can({ singerId: ws.data.singerId }, 'player:control')) break;
					handlePlayerCommand(evt.command, deps, sendToOrigin);
					break;
				case 'tv:telemetry': {
					// Only from the room's TV seat: a phone-app socket's `ended` was a free skip and its position a free seek, and
					// a second /tv (a guest reading along, a forgotten tab) is a copy whose frames would fight the real TV's.
					// The same holds for `failed` and `resume`: only the seated TV can fail a song or release its hold.
					if (!seated(ws)) break;
					const clock = clockFrame(evt, state.playback, serverNow());
					handleTelemetry(
						{
							positionSec: evt.positionSec,
							ended: evt.status === 'ended',
							failed: evt.status === 'failed',
							resume: evt.status === 'resume',
							playing: evt.status === 'playing',
							started: evt.status === 'started',
							entryId: evt.entryId
						},
						deps
					);
					// `ws.publish` skips the sender, so only the copies hear the seat's clock.
					if (clock) ws.publish(roomTvTopic(app.activeRoomId), JSON.stringify(clock));
					break;
				}
				case 'tv:ping': {
					// Any TV screen may time its offset; the answer goes to it alone and moves nothing.
					if (ws.data.role !== 'tv') break;
					const pong = pongFrame(evt.t0, serverNow());
					if (pong) ws.send(JSON.stringify(pong));
					break;
				}
				case 'tv:drift':
					// A copy's report for the host page, and only that: it moves nothing, and the seat has no drift to report.
					if (ws.data.tvKey !== undefined && !seated(ws)) tvScreens.drift(ws.data.roomId!, ws.data.tvKey, evt.ms);
					break;
				case 'tv:audio':
					// The seat's own sound only: a copy's speakers are not the room's.
					if (seated(ws) && (evt.audio === 'ok' || evt.audio === 'locked'))
						seatAudio = { key: ws.data.tvKey!, audio: evt.audio };
					break;
				case 'tv:claim':
					// A tap on a screen carrying a live host session is the host's choice; any other tap makes a stand-in.
					if (ws.data.tvKey !== undefined) {
						const byHost = hostByTokens(app, ws.data.hostToken, ws.data.deviceToken);
						announceSeat(tvSeats.claim(ws.data.roomId!, ws.data.tvKey, byHost));
					}
					// The new seat is the TV now: a hold left waiting for one starts here, as on the seat's hello.
					if (seated(ws)) onTvHello(deps);
					break;
				case 'room:react': {
					const current = state.entries.find((e) => e.id === state.playback.currentEntryId);
					const sent = handleReaction(evt.kind, {
						actorSingerId: ws.data.singerId,
						currentSingerId: current?.singerId ?? null,
						isEnabled: () => app.settings.getRoom(app.activeRoomId).tvReactions,
						colorOf: (id) => app.singers.byId(id)?.color ?? null,
						limiter: reactionLimiter,
						// The TV topic, NEVER `broadcast`: phones are not subscribed to it.
						publishToTv: (e) => server.publish(roomTvTopic(app.activeRoomId), JSON.stringify(e))
					});
					// A count for the singer's night, never who cheered.
					if (sent && current) app.nights.cheered(current.id);
					break;
				}
			}
		},
		close(ws) {
			// In-flight jobs keep their lease and are reclaimed by the reaper at expiry, as for any worker
			// that silently died.
			// Only the CURRENT socket deregisters: a reconnect's hello can land before the old socket's close, and
			// that stale close must not forget the live worker (its heartbeats cannot bring it back).
			if (ws.data.role === 'worker' && ws.data.workerId) {
				// Through the hub, so a worker taking the last copy of a capability with it re-tells "no maker".
				const workerId = ws.data.workerId;
				app.workerHub.workerLeft(() => releaseWorkerSocket(workerSockets, app.workers, workerId, ws));
				return;
			}
			// A screen turned away at open never joined anything, so it has nothing to leave.
			if (ws.data.refused) return;
			if (ws.data.tvKey !== undefined) {
				tvSockets.delete(ws.data.tvKey);
				announceSeat(tvSeats.disconnect(ws.data.roomId!, ws.data.tvKey));
				tvScreens.disconnect(ws.data.roomId!, ws.data.tvKey);
			}
			singerSockets.remove(ws);
			roomSockets.delete(ws);
			// The last socket closing marks AWAY, not gone: chip, place and songs are kept. Expiry to
			// `gone` is the sweep's job. A socket released by a Leave has no singer by now, so it marks nothing.
			if (ws.data.singerId && app.presence.disconnect(ws.data.singerId, app.now())) refreshMembership();
		}
	}
});

// Wired via setPublish so app-driven publishes route through the same instance `deps` uses.
// Every song boundary passes through here: a room's TV that came back mid-song takes its seat at the next one.
let seatEntryId: string | null = null;
const broadcast = (e: ServerEvent) => {
	const topic = broadcastTopicFor(app.activeRoomId);
	// One frame for the room while nothing is hidden; with a surprise waiting, each socket gets its own view of it.
	const holds = app.surpriseHolds.live(app.now());
	const secret = hiddenFrom(state.entries, undefined).length > 0 || holds.size > 0;
	const entry = ring.append(e, secret);
	if (!secret) server.publish(topic, JSON.stringify(deltaFrame(entry, [e])));
	else
		fanOut(
			e,
			state.entries,
			app.mediaById,
			[...roomSockets]
				.filter((ws) => ws.isSubscribed(topic))
				.map((ws) => ({ viewer: ws.data.singerId, send: (f: string) => ws.send(f) })),
			holds,
			(d) => [JSON.stringify(deltaFrame(entry, d))]
		);
	if (state.playback.currentEntryId === seatEntryId && seatEntryId !== null) return;
	seatEntryId = state.playback.currentEntryId;
	announceSeat(tvSeats.boundary(app.activeRoomId));
};
setPublish(broadcast, (e) => server.publish(roomTvTopic(app.activeRoomId), JSON.stringify(e)));

setInterval(refreshMembership, MEMBERSHIP_SWEEP_MS).unref?.();

// State write-behinds on a 250ms debounce, so a `docker stop` inside that window drops the pending write
// unless flushed here. A second signal flushes state and exits at once, without waiting for deletes.
const SHUTDOWN_DELETE_WAIT_MS = 5_000;
let shuttingDown = false;
let mdns: Awaited<ReturnType<typeof startMdns>> = null;
async function gracefulShutdown(signal: string): Promise<void> {
	if (shuttingDown) {
		console.warn(`[core] second ${signal}: flushing state and exiting without waiting.`);
		try {
			state.flushNow();
		} catch (err) {
			console.error('[core] state flush on second signal failed:', err);
		}
		process.exit(1);
	}
	shuttingDown = true;
	console.log(`[core] ${signal} received — flushing state and shutting down.`);
	// Non-zero on a failed flush: exit(0) would tell the supervisor the stop was clean when state was
	// actually lost, and a log line is not visible to an out-of-band probe.
	let ok = true;
	try {
		// Before the state flush, since a delete also removes its queue entries. Awaited, but capped: each
		// re-reads Keep behind the song's writes, and a stalled disk must not hold the state flush.
		const unfinished = await app.pendingDeletes.flush(SHUTDOWN_DELETE_WAIT_MS);
		if (unfinished.length) console.warn(`[core] deletes not finished at shutdown: ${unfinished.join(', ')}`);
		state.flushNow();
		app.reaper.stop();
		await mdns?.stop();
		server.stop();
	} catch (err) {
		ok = false;
		console.error('[core] error during graceful shutdown:', err);
	}
	process.exit(ok ? 0 : 1);
}
// Registered before the awaited route read below, so a stop during startup still flushes state.
process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));

// The address phones should open, from the same pick as the TV's QR. `0.0.0.0` is not one, so it is only the fallback.
// The route is read first so the line ranks the home network over a VM bridge.
await refreshDefaultRoute();
console.log(
	`🎤 Encore on ${startupAddress() ?? `http://${HOST}:${PORT}`} (open /tv on the TV)  (ws:/ws · health:/health${DEV_HARNESS ? ' · harness:/harness' : ''} · ui:${svelteKitFetch ? 'SvelteKit' : 'not built'})`
);

// LAN discovery for TV clients (#1691), on the HTTP listener's own address. An ephemeral run keeps no id on disk.
const discovery = await startDiscovery({
	hostname: HOST,
	info: {
		id: process.env.ENCORE_EPHEMERAL === '1' ? crypto.randomUUID() : instanceId(dataDir()),
		name: serverName(),
		port: PORT,
		version: pkg.version
	}
});
if (discovery) console.log(`[core] LAN discovery on udp ${HOST}:${discovery.port} (ENCORE_DISCOVERY=0 turns it off)`);
// `<name>.local` on the LAN (#1781), on the address the TV shows. It claims the name in the background and logs it.
const anyHost = ['0.0.0.0', '::', ''].includes(HOST.trim());
mdns = await startMdns({
	hostname: HOST,
	port: PORT,
	primary: () => (anyHost ? (lanAddresses(machineNetwork())[0] ?? null) : HOST.trim())
});

// The only place the minted host key is ever written. It rides in the fragment, which no browser sends to a server.
// A specific bind is the only address that answers, unless a join address is declared (a proxy in front).
const boundOrigin = ['0.0.0.0', '::', ''].includes(HOST)
	? null
	: `http://${HOST.includes(':') ? `[${HOST}]` : HOST}:${PORT}`;
const declaredOrigin = app.settings.getGlobal().joinOrigin || process.env.ENCORE_PUBLIC_ORIGIN?.trim();
const hostLink = `${(boundOrigin && !declaredOrigin ? boundOrigin : startupAddress()) ?? boundOrigin ?? `http://localhost:${PORT}`}/host#k=`;
const bootKey = app.hostKey.takeBootKey();
console.log(
	bootKey
		? `[core] Host link: ${hostLink}${bootKey}  (open it on the host's phone to unlock Settings; a new one is made at every start)`
		: `[core] Host link: ${hostLink}<your ENCORE_ADMIN_TOKEN>`
);

if (workerToken.note) console.log(`[core] ${workerToken.note}`);
// Loud, so an open box is not silently exposed.
if (!WORKER_TOKEN) {
	console.warn(
		'[core] No worker token — role=worker WS upgrades are UNAUTHENTICATED. Any device that can reach this ' +
			'port can register as a worker and receive job assignments. Set ENCORE_WORKER_TOKEN, or make ' +
			"core's worker token file writable (its path is in the worker token line)."
	);
}
