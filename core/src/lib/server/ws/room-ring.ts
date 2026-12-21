// The room's delta ring (D-01) and how a broadcast reaches it: one logged rev per command, held for its commit
// (#5428, #5721), and a reconnecting phone's replay of the revs it missed (#5205). `room.ts` builds it once and hands
// it the fan-out (`broadcastNow`, `room-fanout.ts`) and the phone's room now (#5852). See docs/SERVER.md#the-socket-protocol.
import type { ServerEvent } from '../../contract';
import type { ServerFrame } from '../../contract/socket';
import type { Delta, PhoneRoom } from '../../contract/state';
import type { EncoreApp } from '../app';
import { deltasFor, DeltaRing, withoutEnd, type HubDeps } from '../realtime';
import type { Ws } from './socket-data';

/** What the ring reads of the room it belongs to. */
export interface RoomRingRoom {
	state: EncoreApp['state'];
	send: (ws: Ws, f: ServerFrame) => void;
	/** The room's fan-out: one logged rev, each socket sent its deltas. */
	broadcastNow: (e: ServerEvent | null, cheered: boolean) => void;
	/** The room as this phone may see it now. */
	phoneNow: (ws: Ws, deps: HubDeps) => PhoneRoom;
	/** Fixture builds only (#5184): this phone does not hear the night end yet. */
	holdsEnd: (ws: Ws) => boolean;
}

export function createRoomRing({ state, send, broadcastNow, phoneNow, holdsEnd }: RoomRingRoom) {
	// Every room broadcast, logged under one room-global rev for replay (D-01).
	// Each rev logs only the room-wide deltas (as a TV sees them, `me` left out), never the event that caused it.
	const ring = new DeltaRing<Delta[]>();

	/** Every room event, as one logged rev: each socket gets the deltas from the room it last had, coalesced. `e` is
	 *  read only to tell a playback change. `cheered`: a reaction is all that moved, so when the room's only delta is
	 *  `cheers`, which every viewer's room shares, each phone is sent that row and its view takes the new cheers, no
	 *  rebuild (a reaction in a 30-phone room was 30 rooms built and diffed to send them one row). Nor is the room
	 *  read again: it is the one last sent with the new cheers, and a change no publish carried yet waits for the next
	 *  broadcast, as it would were no one cheering. */
	function broadcast(e: ServerEvent | null, { cheered = false }: { cheered?: boolean } = {}): void {
		const command = state.command;
		if (command === null) return broadcastNow(e, cheered);
		// One publish per command (#5428 slice 6): inside one, a broadcast waits for its commit, and all of a command's
		// become one rev. Its event is kept when it decides how the burst goes out: a playback change's flush, or a
		// `nowplaying:changed` that may be skipped when it is all there is.
		const w = waitingFor(command);
		if (!w.send) return void Object.assign(w, { send: true, e, cheered });
		const kept = w.e?.type === 'playback:state' ? w.e : e?.type === 'playback:state' ? e : null;
		const both = w.e?.type === 'nowplaying:changed' && e?.type === 'nowplaying:changed';
		Object.assign(w, { e: kept ?? (both ? e : null), cheered: w.cheered && cheered });
	}
	// What a command holds for its commit (#5721): the room memory its broadcast carries (a TV notice), then the
	// broadcast. A command that throws never sends it; the next one starts its own, and its leftover is dropped.
	let waiting: {
		command: number;
		send: boolean;
		e: ServerEvent | null;
		cheered: boolean;
		held: (() => void)[];
	} | null = null;
	function waitingFor(command: number) {
		if (waiting?.command !== command) {
			waiting = { command, send: false, e: null, cheered: false, held: [] };
			state.afterCommit(() => sendWaiting(command));
		}
		return waiting;
	}
	function sendWaiting(command: number | null): void {
		const w = waiting;
		if (!w) return;
		waiting = null;
		if (w.command !== command) return;
		for (const fn of w.held) fn();
		if (w.send) broadcastNow(w.e, w.cheered);
	}
	/** Room memory the broadcast carries, changed once the command commits, ahead of its broadcast: at once outside
	 *  one. A command that throws never changes it (#5721). */
	function onCommit(fn: () => void): void {
		const command = state.command;
		if (command === null) fn();
		else waitingFor(command).held.push(fn);
	}
	/** After the command's commit, its broadcast, then `fn` (its ack, a phone's `event`): at once outside a command. */
	function afterCommand(fn: () => void): void {
		const command = state.command;
		state.afterCommit(() => {
			sendWaiting(command);
			fn();
		});
	}

	/** The missed revs as this viewer reads them, in ONE frame with this socket's `me` last (#5205): a frame each walked
	 *  the phone through a song already over, its singing screen and after-song included. */
	function replayTo(ws: Ws, missed: { rev: number; d: Delta[] }[], deps: HubDeps): void {
		const now = phoneNow(ws, deps);
		const logged = missed.flatMap((entry) => deltasFor(entry.d, ws.data.singerId));
		const d = holdsEnd(ws) ? withoutEnd(logged) : logged;
		d.push({ type: 'me.patch', patch: now.me });
		// The logged deltas are the room as a TV sees it, so the host's own view (D-40) rides here: a pending invite,
		// or none, clearing one that ended in the gap (#3822).
		// The host's own socket only: with no host and no singer, both ids are undefined.
		if (ws.data.singerId && now.room.host?.by.singerId === ws.data.singerId)
			d.push({ type: 'room.patch', patch: { host: now.room.host } });
		send(ws, { t: 'delta', epoch: ring.epoch, from: missed[0]!.rev, rev: missed.at(-1)!.rev, d });
		ws.data.frames?.clear();
		ws.data.view = now;
	}

	return { ring, broadcast, onCommit, afterCommand, replayTo };
}
