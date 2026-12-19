// Who is in the room (D-20): the room's sockets and each singer's, here and away with its sweep, the quiet host's
// locks (D-02), whether T-03 calls the singer (#5161), and a socket joining, announcing itself and closing. `room.ts`
// builds it once and hands it the room's broadcast (#5852). See docs/SERVER.md#the-socket-protocol.
import { graceMsOf, LEFT_CLOSE_CODE, type ServerEvent } from '../../contract';
import type { RoomNotice, ServerFrame } from '../../contract/socket';
import type { EncoreApp } from '../app';
import type { RoomOutbox } from '../ports/room-outbox';
import { guarded } from '../guarded';
import {
	AWAY_AFTER_MS,
	callingNow,
	hasPendingSongs,
	locksEdge,
	sameMembership,
	SingerSockets,
	subscribeTopicFor,
	tonightOf,
	tvTopicFor,
	youUpMissedOf,
	type Membership
} from '../realtime';
import { sweepRoomCode } from '../rooms/code';
import { hostLocksOpen, hostNow } from '../rooms/room-gate';
import { keepSeatOrEnd } from '../singers/join';
import { showsStartIn, type Ws } from './socket-data';

/** What presence reads of the room it belongs to. */
export interface RoomPresenceRoom {
	app: EncoreApp;
	broadcast: (e: ServerEvent | null) => void;
	roomChanged: (...notices: RoomNotice[]) => void;
	sendEvent: (ws: Ws, e: Extract<ServerFrame, { t: 'event' }>['e']) => void;
}

export function createRoomPresence({ app, broadcast, roomChanged, sendEvent }: RoomPresenceRoom) {
	const state = app.state;

	// A Leave reaches every socket of the leaver, not just the tab that asked (src/lib/server/realtime/singer-sockets.ts).
	const singerSockets = new SingerSockets<Ws>();
	const releaseSinger: RoomOutbox['releaseSinger'] = (singerId) => singerSockets.release(singerId);

	// Every phone and TV socket, so each gets the room as its viewer may see it (#1463).
	const roomSockets = new Set<Ws>();

	// #5161: whether T-03 calls the singer moves with their phones' Start, not only with the room's state, so a phone's
	// hello or close that turns it rebroadcasts (`callTurned`).
	const callDeps = {
		state,
		showsStart: (ids: string[]) => showsStartIn(roomSockets, ids),
		singerAway: (id: string) => app.presence.awaySinceOf(id, app.now()) !== undefined
	};
	function callTurned(was: boolean): void {
		if (callingNow(callDeps) !== was) broadcast(null);
	}

	/** The "You're up" a (re)connected phone missed (`youUpMissedOf`), once per start. */
	function youUpMissed(ws: Ws): void {
		const turn = youUpMissedOf(state.entries, state.playback, ws.data);
		if (!turn) return;
		ws.data.youUpFor = turn.id;
		sendEvent(ws, { kind: 'turn.you-up', turnId: turn.id });
	}

	// `here` holds a socket; `away` is in the room but unreachable, and is still counted.
	let membership: Membership = { here: [], away: [] };

	/** Driven by socket edges AND a timer, because "gone" is a function of elapsed time and no socket event
	 *  announces it. Comparing against the last broadcast keeps a quiet room's sweep silent. */
	function refreshMembership(): void {
		const all = app.presence.evaluate({
			now: app.now(),
			graceMs: graceMsOf(app.settings.getRoom(app.activeRoomId).presenceGraceMinutes),
			hasPendingSongs: (id) => hasPendingSongs(state.entries, id)
		});
		const closed = app.nights.closedAt(app.activeRoomId);
		const next = tonightOf(all, closed, (id) => app.singers.byId(id)?.joinedAt ?? null);
		const same = sameMembership(next, membership);
		// A command that throws drops the presence broadcast, so the next refresh must still see the change (#5740).
		const was = membership;
		state.onRollback(() => (membership = was));
		membership = next;
		sweepRoomCode(app, app.activeRoomId, next.here.length + next.away.length > 0);
		// Published only to the served room's topic, so another party never sees this roster. The new client reads
		// the `person.upsert` deltas this event is diffed into.
		if (!same) broadcast({ type: 'singer:presence', online: next.here, away: next.away });
		hostAwaySweep();
	}

	// D-02: the quiet host's locks lift at `opensAt` and come back with their phone. Both edges are a time or a return,
	// not an op, so the sweep and the socket edges look. shortcut: up to one sweep (20 s) late at `opensAt`.
	let locksOpen = false;
	function hostAwaySweep(): void {
		const host = hostNow(app);
		const open = hostLocksOpen(host, app.now());
		const edge = locksEdge(host, open, locksOpen, app.now());
		if (!edge) return;
		const was = locksOpen;
		state.onRollback(() => (locksOpen = was));
		locksOpen = open;
		if (edge.notice) roomChanged(edge.notice);
		else roomChanged();
	}

	return {
		sockets: roomSockets,
		singerSockets,
		releaseSinger,
		membership: () => membership,
		calling: () => callingNow(callDeps),
		callTurned,
		youUpMissed,
		refreshMembership,

		/** Joins the room once the socket's role has let it in. */
		join(ws: Ws): void {
			// A Leave that landed after the upgrade ended this token, so the socket opens as a spectator.
			// #5377: so does a gone seat's phone back in a room that filled meanwhile; its tab is closed to join again.
			let lost = false;
			singerSockets.bindAtOpen(ws, (token) => {
				const me = app.singers.bySessionToken(token);
				if (!me || me.id !== ws.data.singerId || keepSeatOrEnd(app, me)) return me;
				lost = true;
				return null;
			});
			if (lost && ws.data.role === 'phone') ws.close(LEFT_CLOSE_CODE, 'the room is full');
			roomSockets.add(ws);
			// Own room topic only: isolation is between rooms, not against a viewer of the room this box
			// serves. An unscoped spectator defaults to the served room.
			ws.subscribe(subscribeTopicFor(ws.data.roomId, app.activeRoomId));
			// TVs ALSO hear the TV-only topic; a phone never subscribes to it, so it cannot receive `tv:clock`.
			const tvTopic = tvTopicFor(ws.data.role, ws.data.roomId, app.activeRoomId);
			if (tvTopic) ws.subscribe(tvTopic);
		},

		/** After the role's own open: announce only on the 0→1 transition, so a second tab does not spam the roster. */
		present(ws: Ws): void {
			if (ws.data.singerId && app.presence.connect(ws.data.singerId, app.now())) refreshMembership();
		},

		close(ws: Ws): void {
			singerSockets.remove(ws);
			const was = callingNow(callDeps);
			roomSockets.delete(ws);
			callTurned(was);
			// The last socket closing marks AWAY after 60 s (D-20), not gone: chip, place and songs are kept. Expiry
			// to `gone` is the sweep's job. A socket released by a Leave has no singer by now, so it marks nothing.
			if (ws.data.singerId && app.presence.disconnect(ws.data.singerId, app.now()))
				setTimeout(guarded('room:membership', refreshMembership), AWAY_AFTER_MS).unref?.();
		}
	};
}
