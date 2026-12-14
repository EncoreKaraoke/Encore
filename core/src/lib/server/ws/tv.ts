// role=tv sockets: the room's TV seat, every /tv screen, and the TV-only frames (tv:telemetry, tv:ping, tv:drift,
// tv:audio, tv:claim, tv:extra-off). See src/lib/server/rooms/tv-seat.ts and docs/SERVER.md#the-tv-seat.

import {
	DELETE_UNDO_MS,
	roomTvTopic,
	TV_RESCREEN_CLOSE_CODE,
	type ClientEvent,
	type ServerEvent
} from '../../contract';
import type { ServerFrame } from '../../contract/socket';
import type { TvReload, TvScreenState } from '../../contract/state';
import type { EncoreApp } from '../app';
import { hostNow, tapNamesTv } from '../rooms/room-gate';
import type { HubDeps } from '../realtime/hub';
import { handleTelemetry, onTvHello } from '../realtime/player';
import { clockFrame, pongFrame, serverNow } from '../realtime/tv-clock';
import { RECONNECTING_MS, TvScreens } from '../rooms/tv-screens';
import { TV_RECONNECTING_MS, TvSeats, type SeatNotice } from '../rooms/tv-seat';
import type { PersonRef } from '../../contract/roles';
import { TV_EXTRA_KEYS, type TvExtraKey } from '../../contract/tv-extras';
import { isListed, tvExtrasOf, type ExtraOffReport } from '../tv-extras';

/** What a report's numbers can truly be, so the admin's Needs-you row never shows a client's absurd value: a display
 *  runs at most 240 fps, and a 10 s window holds at most 200 frames over 50 ms. */
export const EXTRA_OFF_MAX_FPS = 240;
export const EXTRA_OFF_MAX_LONG = 200;
const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));

/** D-48's hand-written guard for `tv:extra-off` (API-02): a listed key, one of the two reasons, finite numbers, each
 *  clamped to what it can be (fps to one place, a whole count of long frames). */
export function extraOffReport(evt: Record<string, unknown>): ExtraOffReport | null {
	const { key, reason, medianFps, longFrames } = evt;
	if (typeof key !== 'string' || !(TV_EXTRA_KEYS as readonly string[]).includes(key) || !isListed(key)) return null;
	if (reason !== 'fps' && reason !== 'long-frames') return null;
	if (typeof medianFps !== 'number' || !Number.isFinite(medianFps)) return null;
	if (typeof longFrames !== 'number' || !Number.isFinite(longFrames)) return null;
	return {
		key: key as TvExtraKey,
		reason,
		medianFps: Math.round(clamp(medianFps, EXTRA_OFF_MAX_FPS) * 10) / 10,
		longFrames: Math.round(clamp(longFrames, EXTRA_OFF_MAX_LONG))
	};
}

/** D-41: a resync reads `syncing` this long, then the screen's drift decides again. */
const RESYNC_MS = 2_000;
/** A removed screen's own sockets are shut out after the toast's Undo window and its grace (#1468). */
const SHUT_OUT_AFTER_MS = DELETE_UNDO_MS + 2_000;
/** #4611: each TV socket is pinged this often. The browser answers a ping itself, even from a hidden or busy page. */
export const TV_PING_MS = 2_000;
/** #4611: a TV socket that has sent nothing, not even a pong, for this long is gone without a close (a Wi-Fi drop, a
 *  pulled cable). It is dropped, so the seat's gone windows run as they do for a clean close (tv-seat.ts). */
export const TV_SILENT_MS = 6_000;
import type { Ws } from './socket-data';

type TvEvent = Extract<ClientEvent, { type: `tv:${string}` }>;

type Schedule = (ms: number, run: () => void) => void;
const later: Schedule = (ms, run) => void setTimeout(run, ms).unref?.();

/** For tests, which do not wait out the windows: `shutOutAfterMs` for the Undo window, and `schedule` for the timers
 *  the seat and a closed TV's gone windows run on (#4093). */
export function createTvChannel(
	app: EncoreApp,
	{ shutOutAfterMs = SHUT_OUT_AFTER_MS, schedule = later }: { shutOutAfterMs?: number; schedule?: Schedule } = {}
) {
	const state = app.state;
	// One TV per room: only the seat's socket may end the song or move the playhead. See src/lib/server/rooms/tv-seat.ts.
	const tvSeats = new TvSeats({
		load: (roomId) => app.rooms.tvSeat(roomId),
		save: (roomId, holder) => app.rooms.setTvSeat(roomId, holder),
		loadRoomTv: (roomId) => app.rooms.roomTv(roomId),
		saveRoomTv: (roomId, roomTv) => app.rooms.setRoomTv(roomId, roomTv),
		now: () => app.now(),
		schedule,
		announce: (notices) => announceSeat(notices),
		midSong: () => state.playback.currentEntryId !== null,
		rescreen: (keys) => {
			for (const k of keys) tvSockets.get(k)?.close(TV_RESCREEN_CLOSE_CODE, 'this storage id is another screen');
		}
	});
	const tvSockets = new Map<number, Ws>();
	/** When each TV socket was last heard from, a pong included (#4611). */
	const heardAt = new Map<number, number>();
	let nextTvKey = 0;
	/** #4611: ping the socket until it closes, and drop it once it has been silent for `TV_SILENT_MS`. */
	function watchLink(ws: Ws, key: number): void {
		const tick = () => {
			if (tvSockets.get(key) !== ws) return;
			if (app.now() - (heardAt.get(key) ?? 0) >= TV_SILENT_MS) return ws.terminate();
			ws.ping();
			schedule(TV_PING_MS, tick);
		};
		schedule(TV_PING_MS, tick);
	}
	/** Each removed screen's pending shut-out, by room and id: an Undo or a second removal drops it (#4535). */
	const shutOutTimers = new Map<string, ReturnType<typeof setTimeout>>();
	const dropShutOut = (key: string) => {
		clearTimeout(shutOutTimers.get(key));
		shutOutTimers.delete(key);
	};
	// The room channel's hook: the seat moved, a screen changed, or a gone window ran out, so phones' `tv.status` or
	// `room.patch { screens }` (D-41) may have. The room broadcasts only when one did.
	let statusMayHaveMoved = () => {};
	// The room channel's hook: send a shut-out screen its snapshot (T-15), which says why, or one let back in its `ok`.
	let tellShutOut = (_ws: Ws) => {};
	// The room channel's hook: a screen's own state moved (its `tv:audio`), so its `tv.status` and scene may have.
	let screenChanged = () => {};
	const reloadFrame = (r: TvReload) =>
		JSON.stringify({ t: 'event', e: { kind: 'tv.reload', ...r } } satisfies ServerFrame);
	/** Would a tap on this room's `/tv` take the seat (DL-BLD-65)? The rule `tv:claim` reads. */
	function tapTakes(roomId: string): boolean {
		const whoCanSkip = app.settings?.getRoom(roomId).whoCanSkip ?? 'everyone';
		return tapNamesTv(hostNow(app, roomId), app.now(), whoCanSkip);
	}
	function announceSeat(notices: SeatNotice[]): void {
		// A seat move is a screen's own state (`copy`), even when the phones' status and screens list stay the same
		// (two sockets of one screen).
		if (notices.length) screenChanged();
		else statusMayHaveMoved();
		for (const n of notices) {
			const ws = tvSockets.get(n.key);
			if (ws && n.mine) showEverythingOnSeat(ws.data.roomId!, n.key);
		}
	}
	/** A screen that takes the seat shows the whole stage from then on: the room's TV shows the whole night.
	 *  shortcut: D-41 lets a new seat keep its own `shows`; this predates the new TV, and dropping it is a behaviour
	 *  change for its own PR. */
	function showEverythingOnSeat(roomId: string, key: number): void {
		const screenId = tvScreens.screenOf(roomId, key);
		if (!screenId || tvScreens.show(roomId, screenId) === 'all') return;
		tvScreens.setShow(roomId, screenId, 'all');
		statusMayHaveMoved();
	}
	// Every /tv open in a room, for the host's Screens page (src/lib/server/rooms/tv-screens.ts).
	const tvScreens = new TvScreens(() => app.now());
	/** D-41's rows for the served room: main is the screen whose socket holds the seat, or with no live holder the
	 *  room's TV (the one `remove` refuses), so a dropped TV keeps its card. */
	function screensNow() {
		const room = app.activeRoomId;
		const key = tvSeats.holderKey(room);
		const seat = (key === null ? null : tvScreens.screenOf(room, key)) ?? tvSeats.roomTv(room);
		return tvScreens.screens(room, key, seat, tvSeats.replaced(room));
	}
	/** A change the phones' screens list may show. */
	function changed(ok: boolean): boolean {
		if (ok) statusMayHaveMoved();
		return ok;
	}
	/** D-47: the socket stays open and its snapshot says `removed`, naming who (T-15). It hears no room deltas from
	 *  here, only its own `tv.status`, and it leaves the seat as if it had closed, so the seat moves on. */
	function shutOut(ws: Ws, by?: PersonRef): void {
		ws.data.shutOut = { status: 'removed', ...(by ? { by } : {}) };
		announceSeat(tvSeats.disconnect(ws.data.roomId!, ws.data.tvKey!));
		tellShutOut(ws);
	}
	/** `shutOut` undone: the socket rejoins the seat as on a connect and is sent its whole state again, now `ok`, so
	 *  the page leaves T-15 by itself and hears the room's deltas from there. */
	function letBackIn(ws: Ws): void {
		delete ws.data.shutOut;
		announceSeat(tvSeats.connect(ws.data.roomId!, ws.data.tvKey!, ws.data.tvId, ws.data.tvScreen));
		tellShutOut(ws);
	}
	// The seat's last `tv:audio`, kept with the socket it came from so a new TV reads as unknown until it says.
	let seatAudio: { key: number; audio: 'ok' | 'locked' } | null = null;
	// The seat's last `tv:caps` (D-37), kept the same way.
	let seatCaps: { key: number; canKey: boolean } | null = null;
	let capsChanged: (() => void) | undefined;
	/** D-37: can the room's TV change the key? Unknown until the seat's TV says (`tv:caps`). */
	const canKeyNow = (): boolean | undefined => {
		const key = tvSeats.holderKey(app.activeRoomId);
		return seatCaps && seatCaps.key === key ? seatCaps.canKey : undefined;
	};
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
		connected: () => tvSeats.hasLiveHolder(app.activeRoomId),
		canKey: canKeyNow,
		rename: (id, name) => changed(tvScreens.rename(app.activeRoomId, id, name)),
		remove: (id, by) => {
			const room = app.activeRoomId;
			if (!tvScreens.known(room, id)) return 'unknown';
			// The room's TV only: a screen standing in for it can go (#1249), and the seat waits for the TV again.
			if (id === tvSeats.roomTv(room)) return 'is-tv';
			// D-41: the row stays, naming who, so "Taken out tonight" lists it, and a reconnect is shut out again.
			tvScreens.markRemoved(room, id, by);
			statusMayHaveMoved();
			// The screen itself is told once the toast's Undo has passed, so an Undo leaves it untouched, seat included
			// (the old /tv closes itself on that snapshot). A reconnect in the meantime is shut out at once (`open`).
			const key = `${room}\n${id}`;
			dropShutOut(key);
			const timer = setTimeout(() => {
				shutOutTimers.delete(key);
				if (!tvScreens.isRemoved(room, id)) return;
				// A screen standing in for the room's TV: the seat waits for that TV again before it closes.
				announceSeat(tvSeats.release(room, id));
				for (const k of tvScreens.socketsOf(room, id)) {
					const ws = tvSockets.get(k);
					if (ws && !ws.data.shutOut) shutOut(ws, tvScreens.removedBy(room, id));
				}
			}, shutOutAfterMs);
			timer.unref?.();
			shutOutTimers.set(key, timer);
			return 'ok';
		},
		restore: (id) => {
			const room = app.activeRoomId;
			if (!tvScreens.known(room, id)) return 'unknown';
			if (!tvScreens.restore(room, id)) return 'not-removed';
			dropShutOut(`${room}\n${id}`);
			// T-15 §1: a screen already shut out is let back in on the socket it has, with no reload. One restored inside
			// the Undo window was never told, so it has nothing to undo.
			for (const k of tvScreens.socketsOf(room, id)) {
				const ws = tvSockets.get(k);
				if (ws?.data.shutOut?.status === 'removed') letBackIn(ws);
			}
			statusMayHaveMoved();
			return 'ok';
		},
		restoreAll: () => {
			for (const id of tvScreens.removedIds(app.activeRoomId)) app.screens?.restore(id);
		},
		resync: (id) => {
			const room = app.activeRoomId;
			if (!tvScreens.known(room, id)) return 'unknown';
			const keys = tvScreens.socketsOf(room, id);
			if (!keys.length || tvScreens.isRemoved(room, id)) return 'down';
			const row = tvScreens.screens(room, null, null).find((s) => s.id === id);
			if (row?.sync === 'syncing') return 'ok';
			tvScreens.startSync(room, id, app.now() + RESYNC_MS);
			// Its scene again, whole (one snapshot, as a shut-out screen gets), and the clock to seek to; it settles to ok
			// or behind on its next drift report. shortcut: the position is the seat's last report, not extrapolated.
			const { positionSec, currentEntryId } = state.playback;
			const tick = { status: 'playing', positionSec, entryId: currentEntryId ?? undefined };
			const clock = clockFrame(tick, state.playback, serverNow());
			for (const k of keys) {
				const ws = tvSockets.get(k);
				if (!ws) continue;
				tellShutOut(ws);
				if (clock) ws.send(JSON.stringify(clock));
			}
			statusMayHaveMoved();
			setTimeout(() => statusMayHaveMoved(), RESYNC_MS + 50).unref?.();
			return 'ok';
		},
		screens: () => screensNow(),
		reload: (id, by) => {
			const room = app.activeRoomId;
			const reload: TvReload = { id: crypto.randomUUID(), at: new Date(app.now()).toISOString(), by };
			const keys = tvScreens.socketsOf(room, id);
			for (const k of keys) tvSockets.get(k)?.send(reloadFrame(reload));
			// A socket silent past one ping may already be dead, though not yet dropped (T-16 shows before `TV_SILENT_MS`):
			// the reload is queued for its next connect too, and the page skips one it already did (#5268).
			const live = keys.some((k) => app.now() - (heardAt.get(k) ?? 0) < TV_PING_MS * 1.5);
			if (live) return 'sent';
			// D-47: a screen away tonight gets it when it next connects; one never seen is unknown.
			if (!keys.length && !tvScreens.known(room, id)) return 'unknown';
			tvScreens.queueReload(room, id, reload);
			return 'queued';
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
			const room = app.activeRoomId;
			if (!tvScreens.known(room, id)) return 'unknown';
			if (tvScreens.socketsOf(room, id).includes(tvSeats.holderKey(room) ?? -1)) return 'is-tv';
			tvScreens.setShow(room, id, show);
			statusMayHaveMoved();
			return 'ok';
		}
	};

	/** Is this socket THE room's TV (it holds the seat)? A copy is not, and nothing it sends moves the room. */
	function seated(ws: Ws): boolean {
		return ws.data.tvKey !== undefined && tvSeats.holds(ws.data.roomId!, ws.data.tvKey);
	}

	// Every song boundary passes through `boundary`: a room's TV that came back mid-song takes its seat at the next one.
	let seatEntryId: string | null = null;

	return {
		seated,
		/** THE TV, not any copy: a copy's frames are dropped, so it could neither fail a song nor release a hold. */
		connected: () => tvSeats.hasLiveHolder(app.activeRoomId),
		status: () => tvSeats.status(app.activeRoomId),
		canKey: canKeyNow,
		/** The room channel's hook: the seat's caps changed, so phones' `now.canKey` may have. */
		onCaps(run: () => void): void {
			capsChanged = run;
		},
		onStatus(run: () => void): void {
			statusMayHaveMoved = run;
		},
		onShutOut(run: (ws: Ws) => void): void {
			tellShutOut = run;
		},
		onScreenChange(run: () => void): void {
			screenChanged = run;
		},

		/** D-47: what this socket's screen is told about itself, whole. */
		screenState(ws: Ws): TvScreenState {
			const roomId = ws.data.roomId ?? app.activeRoomId;
			const screenId = (ws.data.tvKey !== undefined && tvScreens.screenOf(roomId, ws.data.tvKey)) || ws.data.tvId || '';
			const show = screenId ? tvScreens.show(roomId, screenId) : 'all';
			const role = show === 'board' ? 'board' : show === 'words' ? 'words' : 'main';
			return {
				id: screenId,
				// D-41's mapping: `all` is the main stage, whichever screen shows it.
				role,
				// Only the seat plays: a second full stage, or a first paint with no socket yet, is a quiet copy.
				...(role === 'main' && !seated(ws) ? { copy: true as const } : {}),
				status: ws.data.shutOut?.status ?? 'ok',
				name: screenId ? tvScreens.nameOf(roomId, screenId) : null,
				...(ws.data.shutOut?.by ? { removedBy: ws.data.shutOut.by } : {}),
				// The cap `isFull` enforces, read once at boot, so the T-15 copy says the number that refused it.
				limit: tvScreens.limit,
				audioBlocked: screenId ? tvScreens.audioBlocked(roomId, screenId) : false
			};
		},

		/** One cookieless screen too many joins nothing: it is sent one snapshot saying `too-many` (T-15) and nothing
		 *  else, and what it sends is dropped. A screen with a cookie never is (tv-screens.ts `isFull`). */
		refuseAtOpen(ws: Ws): boolean {
			const { role, roomId, tvId } = ws.data;
			if (role !== 'tv' || !roomId || !tvScreens.isFull(roomId, tvId)) return false;
			ws.data.refused = true;
			ws.data.shutOut = { status: 'too-many' };
			tellShutOut(ws);
			return true;
		},

		open(ws: Ws): void {
			if (ws.data.role !== 'tv' || !ws.data.roomId) return;
			ws.data.tvKey = ++nextTvKey;
			tvSockets.set(ws.data.tvKey, ws);
			heardAt.set(ws.data.tvKey, app.now());
			watchLink(ws, ws.data.tvKey);
			announceSeat(tvSeats.connect(ws.data.roomId, ws.data.tvKey, ws.data.tvId, ws.data.tvScreen));
			tvScreens.connect(ws.data.roomId, ws.data.tvKey, ws.data.tvId, ws.data.show);
			// The screen's layout, told on every connect. A screen opening into the seat shows the whole stage.
			if (seated(ws)) showEverythingOnSeat(ws.data.roomId, ws.data.tvKey);
			const screenId = tvScreens.screenOf(ws.data.roomId, ws.data.tvKey)!;
			// D-48: a reloaded page tries every extra again; a socket that only reconnected keeps its auto-offs.
			// A-25 sees an auto-off it named go back to On.
			if (ws.data.fresh && tvExtrasOf(app).forgetScreen(screenId)) app.outbox.roomChanged();
			// D-47: a reload asked for while it was away, once, before anything else it is sent.
			const reload = tvScreens.takeReload(ws.data.roomId, screenId);
			if (reload) ws.send(reloadFrame(reload));
			// D-41: a screen taken out tonight stays out across reconnects until a restore.
			if (tvScreens.isRemoved(ws.data.roomId, screenId)) shutOut(ws, tvScreens.removedBy(ws.data.roomId, screenId));
			statusMayHaveMoved();
		},

		/** A reload's old page never talks again; another device that shares its storage id does. */
		heard(ws: Ws): void {
			if (ws.data.tvKey === undefined) return;
			heardAt.set(ws.data.tvKey, app.now());
			announceSeat(tvSeats.heard(ws.data.roomId!, ws.data.tvKey));
		},

		/** The browser's answer to `watchLink`'s ping: the link is up, and nothing else follows from it. */
		ponged(ws: Ws): void {
			if (ws.data.tvKey !== undefined && tvSockets.get(ws.data.tvKey) === ws) heardAt.set(ws.data.tvKey, app.now());
		},

		/** A hold whose fallback came with no TV to play it starts with this TV, from 0 (see player.ts). The seat
		 *  only: a copy must not start a song it cannot report on. */
		greeted(ws: Ws, deps: HubDeps): void {
			if (seated(ws)) onTvHello(deps);
		},

		/** The TV-only frames. False for any other frame. */
		message(ws: Ws, frame: ClientEvent, deps: HubDeps): boolean {
			// `type` is unchecked client input: a non-string must not throw here.
			if (typeof frame.type !== 'string' || !frame.type.startsWith('tv:')) return false;
			// A removed screen's socket stays open (D-47), but nothing it sends moves the seat or the room.
			if (ws.data.shutOut?.status === 'removed') return true;
			const evt = frame as TvEvent;
			switch (evt.type) {
				case 'tv:telemetry': {
					// Only from the room's TV seat: a phone-app socket's `ended` was a free skip and its position a free seek,
					// and a second /tv (a guest reading along, a forgotten tab) is a copy whose frames would fight the real
					// TV's. The same holds for `failed` and `resume`: only the seated TV can fail a song or release its hold.
					if (!seated(ws)) break;
					const clock = clockFrame(evt, state.playback, serverNow());
					handleTelemetry(
						{
							positionSec: evt.positionSec,
							ended: evt.status === 'ended',
							failed: evt.status === 'failed',
							resume: evt.status === 'resume',
							playing: evt.status === 'playing',
							paused: evt.status === 'paused',
							started: evt.status === 'started',
							entryId: evt.entryId,
							// Unchecked client input: only a number is an echo.
							...(typeof evt.headRev === 'number' && { headRev: evt.headRev })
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
					// `app.now()` is the wall clock every TV deadline is set on (the new TV's serverClock reads it).
					const pong = pongFrame(evt.t0, serverNow(), app.now());
					if (pong) ws.send(JSON.stringify(pong));
					break;
				}
				case 'tv:drift':
					// A copy's report for the host page, and only that: it moves nothing, and the seat has no drift to report.
					// The phones hear it only when a card changes (ok, behind, or behind by another tenth).
					if (ws.data.tvKey !== undefined && !seated(ws)) {
						tvScreens.drift(ws.data.roomId!, ws.data.tvKey, evt.ms);
						statusMayHaveMoved();
					}
					break;
				case 'tv:audio': {
					// D-47: a hand-written guard, as every inbound frame has (API-02).
					if (typeof evt.blocked !== 'boolean' || ws.data.tvKey === undefined) {
						ws.send(JSON.stringify({ t: 'reject', opId: '', code: 'bad_request' } satisfies ServerFrame));
						break;
					}
					const screenId = tvScreens.screenOf(ws.data.roomId!, ws.data.tvKey);
					// Recorded on whichever screen said it; only the room's TV's feeds Ready for tonight (a copy's speakers
					// are not the room's), and only the main screen's is mirrored into the scene (tvSnapshotOf).
					if (seated(ws)) seatAudio = { key: ws.data.tvKey, audio: evt.blocked ? 'locked' : 'ok' };
					if (screenId && tvScreens.setAudioBlocked(ws.data.roomId!, screenId, evt.blocked)) screenChanged();
					break;
				}
				case 'tv:caps':
					// The seat's own: a copy does not play the room's song. Phones' `now.canKey` follows it.
					if (seated(ws) && typeof evt.canKey === 'boolean') {
						seatCaps = { key: ws.data.tvKey!, canKey: evt.canKey };
						capsChanged?.();
					}
					break;
				case 'tv:extra-off': {
					// D-48 (TV-66): the screen turned an extra off on its own frames. Marked auto-off for this screen until a
					// reload or the admin's switch; a repeat, or an extra already off, changes nothing (no second Needs-you).
					const report = extraOffReport(evt as unknown as Record<string, unknown>);
					if (!report || ws.data.tvKey === undefined) {
						ws.send(JSON.stringify({ t: 'reject', opId: '', code: 'bad_request' } satisfies ServerFrame));
						break;
					}
					const screenId = tvScreens.screenOf(ws.data.roomId!, ws.data.tvKey);
					// This screen's map loses the extra on the room's next broadcast (`tv.extras`); the admin's Needs-you row
					// comes with its channel's next window.
					const name = screenId ? app.screens?.list().find((s) => s.id === screenId)?.name : undefined;
					if (screenId && tvExtrasOf(app).reportOff(screenId, report, app.now(), name)) app.outbox.roomChanged();
					break;
				}
				case 'tv:claim':
					// A tap takes the seat only with `screens` and `skip` open and anyone allowed to skip (DL-BLD-65,
					// `tapNamesTv`); otherwise it moves nothing and the tab stays a copy that can end nothing.
					if (ws.data.tvKey !== undefined && tapTakes(ws.data.roomId!))
						announceSeat(tvSeats.claim(ws.data.roomId!, ws.data.tvKey, true));
					// The new seat is the TV now: a hold left waiting for one starts here, as on the seat's hello.
					if (seated(ws)) onTvHello(deps);
					break;
			}
			return true;
		},

		close(ws: Ws): void {
			if (ws.data.tvKey === undefined) return;
			tvSockets.delete(ws.data.tvKey);
			heardAt.delete(ws.data.tvKey);
			announceSeat(tvSeats.disconnect(ws.data.roomId!, ws.data.tvKey));
			tvScreens.disconnect(ws.data.roomId!, ws.data.tvKey);
			statusMayHaveMoved();
			// No socket edge marks the gone windows' end (`tv.status`, a screen's `reconnecting`), so look again after each.
			schedule(TV_RECONNECTING_MS + 50, () => statusMayHaveMoved());
			schedule(RECONNECTING_MS + 50, () => statusMayHaveMoved());
		},

		/** Called on every room broadcast: at a song boundary, a room's TV that came back mid-song takes its seat. */
		boundary(): void {
			if (state.playback.currentEntryId === seatEntryId && seatEntryId !== null) return;
			seatEntryId = state.playback.currentEntryId;
			announceSeat(tvSeats.boundary(app.activeRoomId));
		}
	};
}

export type TvChannel = ReturnType<typeof createTvChannel>;
