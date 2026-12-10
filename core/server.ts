// One Bun process serves both SvelteKit and the realtime WS hub — no network hop, one in-process
// authoritative state. See docs/SERVER.md#authority-and-the-hub. Each socket role has its own module under
// src/lib/server/ws/; this file owns the HTTP listener, the upgrade and the dispatch to them.

// Imports below MUST stay relative: `$lib` resolves only via the gitignored .svelte-kit/tsconfig.json,
// which the runtime image never copies — an alias here type-checks locally but fails in the container.
import type { ClientEvent } from './src/lib/contract';
import {
	presentedWorkerToken,
	resolveWorkerToken,
	workerTokenFile,
	workerTokenMatches,
	workerTokenProblem
} from './src/lib/server/jobs/worker-token';
import { IN_CONTAINER } from './src/lib/server/in-container';
import { stateDirProblems } from './src/lib/server/state-dirs';
import { mediaStoreProblem } from './src/lib/server/media/store-problem';
import { getApp } from './src/lib/server/app';
import { readSessionToken } from './src/lib/server/singers/repository';
import { isForeignRoom, broadcastTopicFor } from './src/lib/server/realtime/room-scope';
import { tvRoomId } from './src/lib/server/rooms/tv-room';
import { tvIdOf, readTvScreen } from './src/lib/server/rooms/tv-seat';
import { parseTvShow } from './src/lib/server/rooms/tv-screens';
import { harnessHtml, phoneHtml } from './src/lib/server/dev-harness';
import { socketRole, socketSingerId, type SocketData, type Ws } from './src/lib/server/ws/socket-data';
import { guarded } from './src/lib/server/guarded';
import { errorLine } from './src/lib/error-report';
import { createWorkerChannel } from './src/lib/server/ws/worker';
import { createTvChannel } from './src/lib/server/ws/tv';
import { createRoomChannel } from './src/lib/server/ws/room';
import { createAdminChannel } from './src/lib/server/ws/admin';
import { adminSessionOf, adminTokens } from './src/lib/server/admin/session';
import {
	fallbackJoinOrigin,
	lanAddresses,
	machineNetwork,
	refreshDefaultRoute,
	startupAddress
} from './src/lib/server/public-origin';
import { fromOurOrigin } from './src/lib/server/http/same-origin';
import { refuseForeignHost, requestUrl, unreadableHost } from './src/lib/server/http/allowed-host';
import { MAX_BODY_BYTES, MAX_FRAME_BYTES } from './src/lib/server/http/limits';
import { adminLinkLine, adminTokenProblem } from './src/lib/server/host-key';
import { instanceId, serverName, startDiscovery } from './src/lib/server/discovery';
import { startMdns } from './src/lib/server/mdns';
import { dataDir } from './src/lib/server/db/index';
import { knownZone } from './src/lib/server/nights/year';
import { releaseVersion } from './src/lib/server/release-version';

/** The /harness pages are a manual debugging tool, not a feature. Read once so the routes below cannot
 *  disagree with the banner about whether they are mounted. */
const DEV_HARNESS = process.env.ENCORE_DEV_HARNESS === '1';

const ASKED_PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';

// A role=worker upgrade must present a matching token (`Authorization: Bearer`, #4640) or get 401 — otherwise any
// LAN device could register as a worker and fabricate job completions. Unset, core makes one in a file the worker reads.
const workerToken = resolveWorkerToken(process.env.ENCORE_WORKER_TOKEN, workerTokenFile(), IN_CONTAINER);
const WORKER_TOKEN = workerToken.token;
let warnedQueryToken = false;

// Refused before anything boots: a short fixed key or worker token is one a LAN device could guess.
const refusals = [
	adminTokenProblem(process.env.ENCORE_ADMIN_TOKEN),
	workerTokenProblem(process.env.ENCORE_WORKER_TOKEN),
	mediaStoreProblem(process.env),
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

// One module per socket role (src/lib/server/ws/). The TV channel comes first: the room's broadcast reads its seat.
const workers = createWorkerChannel(app);
const tv = createTvChannel(app);
const room = createRoomChannel(app, tv);
const admin = createAdminChannel(app);

// Runs AFTER getApp()'s boot recovery has already reconciled. See docs/SERVER.md#the-attempt-ledger.
app.reaper.start();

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

const server = Bun.serve<SocketData>({
	port: ASKED_PORT,
	hostname: HOST,
	idleTimeout: 30,
	maxRequestBodySize: MAX_BODY_BYTES,

	async fetch(req, server) {
		const url = requestUrl(req);
		if (!url) return unreadableHost();
		// Before every route, SvelteKit's included, so a DNS-rebinding page reaches nothing.
		const foreign = refuseForeignHost(req, url);
		if (foreign) return foreign;

		if (url.pathname === '/ws') {
			const role = socketRole(url.searchParams.get('role'));
			if (!role) return new Response('unknown socket role', { status: 400 });
			// CORS does not cover a WebSocket, so a page on another site could otherwise open one with this phone's cookie.
			if (!fromOurOrigin(req, url)) return new Response('websocket from another site refused', { status: 403 });
			// role=worker carries dispatch authority: refuse with 401 rather than upgrading it.
			if (role === 'worker') {
				const presented = presentedWorkerToken(req.headers, url);
				if (!workerTokenMatches(presented.token, WORKER_TOKEN)) {
					return new Response('unauthorized worker', { status: 401 });
				}
				// Once a boot, not per reconnect, and never the token: an older worker still sends it in the URL (#4640).
				if (presented.viaQuery && !warnedQueryToken) {
					warnedQueryToken = true;
					console.warn(
						'[core] a worker sent its token in the /ws URL, where a proxy logs it; update the worker, which sends it in a header. The URL form goes in the next release.'
					);
				}
			}
			// D-45: the admin session is checked at the upgrade; none, no upgrade.
			if (role === 'admin') {
				const tokens = adminTokens(req.headers.get('cookie'));
				if (!adminSessionOf(app, tokens)) return new Response('admin session required', { status: 401 });
				if (server.upgrade(req, { data: { role, admin: tokens } })) return undefined as unknown as Response;
				return new Response('ws upgrade failed', { status: 400 });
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
			const show = role === 'tv' ? parseTvShow(url.searchParams.get('show')) : null;
			// The /tv page's QR address with no saved one, from this same browser's request (03 D-21). A saved address
			// is read on each snapshot instead, so a change on Settings reaches an open TV (#2154).
			const join = role === 'tv' ? fallbackJoinOrigin(req, url) : undefined;
			// A TV has no viewer (#2320): no guest's unredacted deltas or old-UI events, and nobody counted as here.
			const singerId = socketSingerId(role, me?.id);
			// A joined phone's zone (`?tz=`) is the room's clock for night phases when TZ is unset (#2346).
			const tz = singerId ? knownZone(url.searchParams.get('tz')) : null;
			if (tz && singerId) {
				app.phoneZone = tz;
				// shortcut: one entry per singer who ever joined, never pruned; a party is tens of phones.
				(app.phoneZones ??= new Map()).set(singerId, tz);
			}
			// D-48: a TV page's first socket says so, so its screen tries every extra again (a reload, not a reconnect).
			const fresh = role === 'tv' && url.searchParams.get('fresh') === '1';
			const data = { role, singerId, sessionToken, roomId, tvId, tvScreen, show, joinOrigin: join, fresh };
			if (server.upgrade(req, { data })) return undefined as unknown as Response;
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
		maxPayloadLength: MAX_FRAME_BYTES,
		// #3808: every handler guarded, so one that throws (SQLITE_BUSY, SQLITE_FULL) is logged and the server carries on.
		open: guarded('ws:open', (ws: Ws) => {
			if (ws.data.role === 'worker') return;
			if (ws.data.role === 'admin') return admin.open(ws, ws.data.admin ?? {});
			room.open(ws);
			if (tv.refuseAtOpen(ws)) return;
			room.join(ws);
			tv.open(ws);
			room.present(ws);
		}),
		message: guarded('ws:message', (ws: Ws, raw: string | Buffer) => {
			if (ws.data.role === 'worker') return workers.message(ws, raw);
			if (ws.data.role === 'admin') return admin.message(ws, raw);
			if (ws.data.refused) return;
			let decoded: unknown;
			try {
				decoded = JSON.parse(String(raw));
			} catch {
				return;
			}
			const deps = room.depsFor(ws);
			// Every frame mutates app.activeRoomId, so a socket scoped to a different room is dropped
			// outright. An unscoped spectator passes this gate but stays refused below.
			if (isForeignRoom(ws.data.roomId, app.activeRoomId)) return; // drop the frame, reply nothing
			tv.heard(ws);
			if (room.envelope(ws, decoded, deps)) return;
			if (decoded === null || typeof decoded !== 'object') return;
			const evt = decoded as ClientEvent;
			// #3957: a phone's frames are all D-01 envelopes above; the TV's own frames are the only others.
			tv.message(ws, evt, deps);
		}),
		// #4611: a TV's answer to the channel's ping keeps its socket, so a link gone without a close is noticed.
		pong: guarded('ws:pong', (ws: Ws) => tv.ponged(ws)),
		close: guarded('ws:close', (ws: Ws) => {
			if (ws.data.role === 'worker') return workers.close(ws);
			if (ws.data.role === 'admin') return admin.close(ws);
			// A screen turned away at open never joined anything, so it has nothing to leave.
			if (ws.data.refused) return;
			tv.close(ws);
			room.close(ws);
		})
	}
});

// `PORT=0` asks the OS for a free port (test cores, #2411); from here on PORT is the one bound, for every address built.
const PORT = server.port ?? ASKED_PORT;
process.env.PORT = String(PORT);

room.bind(server);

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
			console.error(`[core] state flush on second signal failed: ${errorLine(err)}`);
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
		console.error(`[core] error during graceful shutdown: ${errorLine(err)}`);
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
// Its version is the build's, as on G-36 and A-07 (#4134), not package.json's.
const discovery = await startDiscovery({
	hostname: HOST,
	info: {
		id: process.env.ENCORE_EPHEMERAL === '1' ? crypto.randomUUID() : instanceId(dataDir()),
		name: serverName(),
		port: PORT,
		version: releaseVersion()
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
const linkOrigin = (boundOrigin && !declaredOrigin ? boundOrigin : startupAddress()) ?? boundOrigin;
console.log(adminLinkLine(linkOrigin ?? `http://localhost:${PORT}`, app.hostKey.mintedKey()));

// One line either way. With no token every role=worker upgrade gets 401 until the next boot.
if (!WORKER_TOKEN)
	console.error(
		`[core] ${workerToken.note}; every role=worker socket is refused. Set ENCORE_WORKER_TOKEN, or make that file ` +
			'readable and writable by core, then restart.'
	);
else if (workerToken.note) console.log(`[core] ${workerToken.note}`);
