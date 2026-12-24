// Who is sent the room, and when: the fan-out of each logged rev as per-socket deltas, a socket's whole snapshot, and
// the fixture door's room (D-32). What a viewer's room is stays in `room-view.ts`. Split from room.ts (#5852).

import type { ServerEvent } from '../../contract';
import type { SentCheer } from '../../contract/ops';
import type { ServerFrame } from '../../contract/socket';
import type { Cheers, Delta, PhoneCheers, PhoneRoom, RoomSnapshot, TvSnapshot } from '../../contract/state';
import type { PersonRef } from '../../contract/roles';
import type { EncoreApp } from '../app';
import type { RoomOutbox } from '../ports/room-outbox';
import {
	broadcastTopicFor,
	deltasFor,
	diffSnapshots,
	hiddenFrom,
	isResumed,
	leadInEndsAt,
	phoneCheers,
	syncEvent,
	warmLeadIn,
	youUpPeople,
	youUpStart,
	type HubDeps,
	type Sync
} from '../realtime';
import { nextPlayable } from '../rotation';
import type { FixtureTv } from '../fixture-tv';
import { diffTv } from '../tv/tv-diff';
import { servedBuild } from '../build-version';
import type { createRoomPresence } from './room-presence';
import type { createRoomRing } from './room-ring';
import type { createRoomTv } from './room-tv';
import type { createRoomView } from './room-view';
import type { TvChannel } from './tv';
import type { Ws } from './socket-data';

type RoomView = ReturnType<typeof createRoomView>;
type RoomTv = ReturnType<typeof createRoomTv>;

export interface RoomFanoutRoom {
	app: EncoreApp;
	tv: TvChannel;
	send: (ws: Ws, f: ServerFrame) => void;
	ring: ReturnType<typeof createRoomRing>['ring'];
	presence: Pick<ReturnType<typeof createRoomPresence>, 'sockets'>;
	view: Pick<RoomView, 'stageBeat' | 'roomFacts' | 'viewOf' | 'asPhone'>;
	roomTv: Pick<RoomTv, 'holds' | 'timedBroadcast' | 'turnWaits' | 'armHold' | 'tvSnapshotOf'>;
	/** D-24: the singers being removed now, and by whom; `room.ts`'s `removedYou` fills it for one broadcast. */
	removing: Map<string, PersonRef>;
	cheersNow: () => Cheers;
	/** NEW-01: a singer's person's recent cheers, newest first. */
	sentCheers: (singerId: string) => SentCheer[];
	syncNow: () => Sync;
	/** The stage moved in a broadcast: the phase clock turns at once (D-22). */
	stageMoved: () => void;
}

export function createRoomFanout({
	app,
	tv,
	send,
	ring,
	presence,
	view,
	roomTv,
	removing,
	cheersNow,
	sentCheers,
	syncNow,
	stageMoved
}: RoomFanoutRoom) {
	const state = app.state;
	const roomSockets = presence.sockets;
	const { stageBeat, roomFacts, viewOf, asPhone } = view;
	/** The singer's recent row when it is not the one `seen` holds; null when it is. */
	const rowMoved = (singerId: string, seen: PhoneRoom): SentCheer[] | null => {
		const row = sentCheers(singerId);
		return JSON.stringify(row) === JSON.stringify(seen.me.recentCheers ?? []) ? null : row;
	};
	const { holds, timedBroadcast, turnWaits, armHold, tvSnapshotOf } = roomTv;

	// The room as a TV sees it after the last broadcast: what the ring's deltas are taken from.
	let tvView: RoomSnapshot | null = null;
	/** The start `turn.you-up` was last sent for, so each start is told once. */
	let youUpSent: string | null = null;
	let stageSeen = state.playback.currentEntryId;

	/** A TV's or a phone's snapshot, with the build core serves now, so a page on an older one moves at a quiet moment (#4133). */
	const sendSnapshot = (ws: Ws, epoch: string, rev: number, room: PhoneRoom | TvSnapshot) =>
		send(ws, { t: 'snapshot', epoch, rev, room, ...(servedBuild.version && { build: servedBuild.version }) });

	/** The whole room, as this socket's viewer may see it; its deltas count from here. */
	function snapshotTo(ws: Ws, deps: HubDeps): void {
		const sync = syncEvent(state, deps);
		const room = viewOf(ws.data.singerId, sync);
		ws.data.frames?.clear();
		ws.data.view = ws.data.role === 'tv' ? room : asPhone(room, ws);
		// A TV is sent the D-21 TvSnapshot, built with no viewer (#2320): a TV socket carries no singer.
		if (ws.data.role === 'tv') ws.data.tv = tvSnapshotOf(ws, room);
		// D-32: once the fixture door has loaded a room, a TV that asks again (its hello, a resync after the real room's
		// next delta) is sent that room, so a T- screen stays on its fixture. Its deltas still count from the real one.
		if (ws.data.role === 'tv' && fixture) {
			const room = tvSnapshotOf(ws, fixture.room, fixture.facts);
			sendSnapshot(ws, fixture.epoch, fixture.rev, room);
			return;
		}
		// A phone in the served room is sent that room too, as the door broadcast it there: its hello, so a page that
		// decides once on its first snapshot decides on the fixture (G-32's cold sheet), and its resync, so the real
		// room's next delta (the maker verdict 10 s after boot) does not take it off the fixture. Only a fixture build
		// loads one, so everywhere else `fixture` stays null and a resync is sent the real room.
		if (fixture && ws.isSubscribed(broadcastTopicFor(app.activeRoomId))) {
			sendSnapshot(ws, fixture.epoch, fixture.rev, asPhone(fixture.room));
			return;
		}
		sendSnapshot(ws, ring.epoch, ring.rev, ws.data.tv ?? ws.data.view);
	}

	// D-32: the fixture door's room to every socket of the served room, a phone its RoomSnapshot and a TV its own
	// TvSnapshot. Neither socket's view moves: its next real frame is of another epoch, so the client resyncs, and a
	// phone and a TV are each sent this one again (`snapshotTo`). Only a fixture build loads one.
	let fixture: FixtureTv | null = null;
	const publishFixture: RoomOutbox['publishFixture'] = (f) => {
		fixture = f;
		const { epoch, rev, room, facts } = f;
		const topic = broadcastTopicFor(app.activeRoomId);
		for (const ws of roomSockets)
			if (ws.isSubscribed(topic))
				sendSnapshot(ws, epoch, rev, ws.data.role === 'tv' ? tvSnapshotOf(ws, room, facts) : asPhone(room));
	};
	const publishFixtureCheers: RoomOutbox['publishFixtureCheers'] = (epoch, rev, cheers) => {
		const frame = (c: PhoneCheers) => JSON.stringify({ t: 'delta', epoch, rev, d: [{ type: 'cheers', ...c }] });
		const [tvFrame, phoneFrame] = [frame(cheers), frame(phoneCheers(cheers))];
		const topic = broadcastTopicFor(app.activeRoomId);
		for (const ws of roomSockets) if (ws.isSubscribed(topic)) ws.send(ws.data.role === 'tv' ? tvFrame : phoneFrame);
	};

	/** The room's fan-out (`broadcast`, `room-ring.ts`, calls it once per rev): each socket gets the deltas from the
	 *  room it last had, coalesced. */
	function broadcastNow(e: ServerEvent | null, cheered: boolean): void {
		const topic = broadcastTopicFor(app.activeRoomId);
		// The card on show as this broadcast begins: building the views below can run it out (#5475).
		const cardOnShow = holds.endsAt();
		const secret = hiddenFrom(state.entries, undefined).length > 0;
		// D-37: "You're up" once per start, to every phone of the turn's singer and accepted partner, never the TV.
		const start = youUpStart(state.entries, state.playback, {
			intro: !!state.playback.introUntil || leadInEndsAt({ state }) !== null,
			resumed: isResumed(state),
			sent: youUpSent
		});
		youUpSent = start.sentNow;
		const upTurn = start.turn;
		const quick = cheered && tvView !== null && !upTurn && removing.size === 0;
		// DL-OWN-22: the next turn's lead-in is read ahead, so its intro knows which path to take.
		if (!quick) {
			const next = nextPlayable(state.entries, app.mediaById).next;
			if (next) void warmLeadIn(app.mediaStore, app.mediaById.get(next.mediaId));
		}
		const sync = quick ? null : syncNow();
		const facts = quick ? null : roomFacts();
		const nextTv = quick ? { ...tvView!, cheers: cheersNow() } : viewOf(undefined, sync!, facts!);
		// #5264: a card asked for shows, and gets its end, on core's clock whether or not a TV is connected.
		const cardWas = holds.endsAt();
		holds.at(app.now(), nextTv.now === null, turnWaits());
		// #5351: a card cut short with none to replace it hands the gap on now; its timer was the turn's only start.
		if (holds.cut() && !holds.due(app.now())) setTimeout(timedBroadcast, 0);
		const newCard = holds.endsAt() !== cardWas;
		const roomWide = diffSnapshots(tvView ?? nextTv, nextTv).filter((x) => x.type !== 'me.patch');
		// #4242: `nowplaying:changed` follows every line op's own publish, so it usually finds the room as that left it.
		// When neither the room as a TV sees it nor any TV screen's own state moved, no socket's view is rebuilt for it.
		// A beat whose minute moved is in `roomWide`, so it is never skipped. Pinned by one-broadcast.test.ts.
		const still = !newCard && roomWide.length === 0;
		if (e?.type === 'nowplaying:changed' && tvView && still && !tvScreenMoved(topic, nextTv)) return;
		// D-26: this broadcast carries the current minute's onset window to every socket (a reaction's carries the last).
		if (!quick) stageBeat.markSent(state.playback.positionSec);
		tvView = nextTv;
		const entry = ring.append(roomWide, secret);
		youUpSent = start.sentAfter;
		const upTo = new Set(upTurn ? youUpPeople(upTurn) : []);
		const cheersOnly = cheered && !upTurn && removing.size === 0 && roomWide.every((x) => x.type === 'cheers');
		// #4308: the phones' copy of a reaction's row, made once.
		const phoneWide = cheersOnly ? deltasFor(roomWide, undefined) : roomWide;
		for (const ws of roomSockets) {
			if (!ws.isSubscribed(topic) || !ws.data.view || !ws.data.frames) continue;
			// A socket with no viewer sees the TV's room, built once above.
			// NEW-01: on a reaction's broadcast, the sender's phones get their new recent row with the cheers row.
			const row = cheersOnly && !ws.data.tv && ws.data.singerId ? rowMoved(ws.data.singerId, ws.data.view) : null;
			const next =
				ws.data.singerId === undefined
					? nextTv
					: cheersOnly && (quick || !ws.data.tv)
						? { ...ws.data.view, cheers: nextTv.cheers, ...(row && { me: { ...ws.data.view.me, recentCheers: row } }) }
						: viewOf(ws.data.singerId, sync!, facts!);
			const seen = ws.data.tv ? next : asPhone(next, ws);
			const diff = ws.data.tv
				? tvDeltas(ws, next)
				: cheersOnly
					? row
						? [...phoneWide, { type: 'me.patch' as const, patch: { recentCheers: row } }]
						: phoneWide
					: diffSnapshots(ws.data.view, seen);
			const youUp = upTurn && !ws.data.tv && ws.data.singerId && upTo.has(ws.data.singerId);
			if (youUp) ws.data.youUpFor = upTurn.id;
			// D-47: a removed screen hears no room deltas, and no old-TV events, only its own `tv.status`.
			const removed = ws.data.shutOut?.status === 'removed';
			const d: Delta[] = removed
				? diff.filter((x) => x.type === 'tv.status')
				: youUp
					? [...diff, { type: 'turn.you-up', turnId: upTurn.id }]
					: diff;
			ws.data.view = seen;
			const by = ws.data.singerId ? removing.get(ws.data.singerId) : undefined;
			if (by) {
				// What was waiting is from before the removal; the removal's own frame leads with it, and goes now.
				ws.data.frames.flush();
				d.unshift({ type: 'room.removed-you', by });
			}
			ws.data.frames.push(entry.rev, d);
			// A playback change goes out after the burst it belongs to, not with the next window: a failed song's hold
			// and the stage change are one burst, and split apart the TV starts the next song under the notice
			// (wont-play.spec.ts). It holds only while each burst publishes with no await in it.
			if (e?.type === 'playback:state') {
				const frames = ws.data.frames;
				queueMicrotask(() => frames.flush());
			}
		}
		tv.boundary();
		armHold();
		// A card that ran out inside this broadcast, before its timer fired, took that timer with it: its end still
		// starts the turn that waited for it, as the timer would have (#5475). A slow timer stalled the room here.
		if (cardOnShow !== null && holds.endsAt() === null) setTimeout(timedBroadcast, 0).unref?.();
		if (state.playback.currentEntryId !== stageSeen) {
			stageSeen = state.playback.currentEntryId;
			stageMoved();
		}
	}
	/** Would any TV screen of the room get a delta from `room` (its notices, holds and scene ride beside the room)? */
	function tvScreenMoved(topic: string, room: RoomSnapshot): boolean {
		for (const ws of roomSockets)
			if (ws.data.tv && ws.isSubscribed(topic) && diffTv(ws.data.tv, tvSnapshotOf(ws, room)).length) return true;
		return false;
	}
	/** A TV's screen from the room it is sent now: the `tv.*` deltas from the screen it last had. */
	function tvDeltas(ws: Ws, room: RoomSnapshot): Delta[] {
		const next = tvSnapshotOf(ws, room);
		const d = diffTv(ws.data.tv!, next);
		ws.data.tv = next;
		return d;
	}

	return {
		broadcastNow,
		snapshotTo,
		publishFixture,
		publishFixtureCheers,
		/** The room as a TV saw it at the last broadcast, or null before the first. */
		tvView: () => tvView,
		/** The ring's deltas count from the room as it is now, so a replay across the first broadcast is whole. */
		seedTvView: () => {
			tvView = viewOf(undefined, syncNow());
		}
	};
}
