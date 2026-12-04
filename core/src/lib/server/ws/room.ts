// What every phone and TV socket shares: the D-01 envelope (hello, hb, resync, cmd), the delta ring, the room
// broadcast with per-viewer surprise redaction, and presence. See docs/SERVER.md#the-socket-protocol.

import type { Server } from 'bun';
import { graceMsOf, roomTvTopic, type ServerEvent } from '../../contract';
import { parseClientFrame, type ServerFrame } from '../../contract/socket';
import { buildHubDeps, setPublish, type EncoreApp } from '../app';
import { syncEvent, type HubDeps } from '../realtime/hub';
import { nowPlayingEvent } from '../realtime/player';
import { DeltaRing, SnapshotPacer, type Logged } from '../realtime/ring';
import { broadcastTopicFor, subscribeTopicFor, tvTopicFor } from '../realtime/room-scope';
import { SingerSockets } from '../realtime/singer-sockets';
import { fanOut, hiddenFrom, redactFor } from '../realtime/surprise';
import type { SocketData, Ws } from './socket-data';
import type { TvChannel } from './tv';

// The grace clock starts when a singer's last pending song leaves the queue, so a queue change moves
// membership as surely as a socket closing. 20s balances timeliness against a per-tick scan.
const MEMBERSHIP_SWEEP_MS = 20_000;

export function createRoomChannel(app: EncoreApp, tv: TvChannel) {
	const state = app.state;
	let server: Server<SocketData> | null = null;

	// Dedupes resent client ops across reconnects, so a retry never double-applies.
	const seenOps = new Set<string>();

	// Every room broadcast, logged under one room-global rev for replay (D-01).
	const ring = new DeltaRing<ServerEvent>();

	// A Leave reaches every socket of the leaver, not just the tab that asked (src/lib/server/realtime/singer-sockets.ts).
	const singerSockets = new SingerSockets<Ws>();
	app.releaseSinger = (singerId) => singerSockets.release(singerId);

	// Every phone and TV socket, so a frame naming a surprise song (#1463) can go to each as its viewer may see it.
	const roomSockets = new Set<Ws>();
	function redactedFor(ws: Ws, e: ServerEvent): ServerEvent[] {
		return redactFor(e, state.entries, ws.data.singerId, app.mediaById, app.surpriseHolds.live(app.now()));
	}
	/** To one socket, as its viewer may see it: the only way a queue or song frame reaches a single client. */
	function sendTo(ws: Ws, e: ServerEvent): void {
		for (const f of redactedFor(ws, e)) ws.send(JSON.stringify(f));
	}
	const send = (ws: Ws, f: ServerFrame) => ws.send(JSON.stringify(f));
	/** One logged delta as one frame, so a socket's revs stay contiguous even when its redacted copy is empty. */
	const deltaFrame = (entry: Logged<ServerEvent>, d: ServerEvent[]): ServerFrame => ({
		t: 'delta',
		epoch: ring.epoch,
		from: entry.rev,
		rev: entry.rev,
		d
	});
	/** The whole room, as this socket's viewer may see it. */
	function snapshotTo(ws: Ws, deps: HubDeps): void {
		const playback = { type: 'playback:state', state: state.playback, rev: state.rev } satisfies ServerEvent;
		const legacy = [syncEvent(state, deps), playback, nowPlayingEvent(deps)].flatMap((e) => redactedFor(ws, e));
		send(ws, { t: 'snapshot', epoch: ring.epoch, rev: ring.rev, room: { legacy } });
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
		// Published only to the served room's topic, so another party never sees this roster. A delta like any other.
		if (!same) broadcast({ type: 'singer:presence', online: next.here, away: next.away });
	}

	// A hook for the same reason app.toWorker is one: the SvelteKit route bundle shares the app INSTANCE via
	// the Symbol.for('encore.app') global but not this module's scope, so a route (/api/leave) cannot reach
	// `membership` or the function above. Anything that changes who is in the room without a socket edge has to
	// say so, or the next hello reply is built from a cache that still lists them.
	app.refreshMembership = refreshMembership;

	/** Every room event, to every socket of the room, as one logged delta (D-01). */
	function broadcast(e: ServerEvent): void {
		const topic = broadcastTopicFor(app.activeRoomId);
		// One frame for the room while nothing is hidden; with a surprise waiting, each socket gets its own view of it.
		const holds = app.surpriseHolds.live(app.now());
		const secret = hiddenFrom(state.entries, undefined).length > 0 || holds.size > 0;
		const entry = ring.append(e, secret);
		if (!secret) server?.publish(topic, JSON.stringify(deltaFrame(entry, [e])));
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
		tv.boundary();
	}
	/** The TV topic, NEVER `broadcast`: phones are not subscribed to it. */
	const publishToTv = (e: ServerEvent) => server?.publish(roomTvTopic(app.activeRoomId), JSON.stringify(e));

	return {
		broadcast,
		publishToTv,
		sendTo,
		refreshMembership,

		/** Wired once the listener exists, so app-driven publishes route through the same instance `deps` uses. */
		bind(s: Server<SocketData>): void {
			server = s;
			setPublish(broadcast, publishToTv);
			setInterval(refreshMembership, MEMBERSHIP_SWEEP_MS).unref?.();
		},

		open(ws: Ws): void {
			ws.data.pacer = new SnapshotPacer(
				() => app.now(),
				(ms, run) => setTimeout(run, ms)
			);
		},

		/** Joins the room once the socket's role has let it in. */
		join(ws: Ws): void {
			// A Leave that landed after the upgrade ended this token, so the socket opens as a spectator.
			singerSockets.bindAtOpen(ws, (token) => app.singers.bySessionToken(token));
			roomSockets.add(ws);
			// Own room topic only: isolation is between rooms, not against a viewer of the room this box
			// serves. An unscoped spectator defaults to the served room.
			ws.subscribe(subscribeTopicFor(ws.data.roomId, app.activeRoomId));
			// TVs ALSO hear the TV-only topic; a phone never subscribes to it, so it cannot receive `room:reacted`.
			const tvTopic = tvTopicFor(ws.data.role, ws.data.roomId, app.activeRoomId);
			if (tvTopic) ws.subscribe(tvTopic);
		},

		/** After the role's own open: announce only on the 0→1 transition, so a second tab does not spam the roster. */
		present(ws: Ws): void {
			if (ws.data.singerId && app.presence.connect(ws.data.singerId)) refreshMembership();
		},

		/** buildHubDeps (app.ts) wires every app-derived hook; only per-socket values are supplied here. */
		depsFor(ws: Ws): HubDeps {
			return buildHubDeps(app, {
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
				tvConnected: tv.connected
			});
		},

		/** The D-01 envelope (`t`), guarded before any field is read (API-02). False for a frame that is not one. */
		envelope(ws: Ws, decoded: unknown, deps: HubDeps): boolean {
			if (decoded === null || typeof decoded !== 'object' || !('t' in decoded)) return false;
			const parsed = parseClientFrame(decoded);
			if (!parsed.ok) {
				if (parsed.opId) send(ws, { t: 'reject', opId: parsed.opId, code: 'bad_request' });
				return true;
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
					return true;
			}
			// On `hb` too, so a screen that took the seat while connected still starts a waiting hold.
			tv.greeted(ws, deps);
			return true;
		},

		close(ws: Ws): void {
			singerSockets.remove(ws);
			roomSockets.delete(ws);
			// The last socket closing marks AWAY, not gone: chip, place and songs are kept. Expiry to
			// `gone` is the sweep's job. A socket released by a Leave has no singer by now, so it marks nothing.
			if (ws.data.singerId && app.presence.disconnect(ws.data.singerId, app.now())) refreshMembership();
		}
	};
}

export type RoomChannel = ReturnType<typeof createRoomChannel>;
