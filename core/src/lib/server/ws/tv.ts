// role=tv sockets: the room's TV seat, every /tv screen, and the TV-only frames (tv:telemetry, tv:ping, tv:drift,
// tv:audio, tv:claim). See src/lib/server/rooms/tv-seat.ts and docs/SERVER.md#the-tv-seat.

import { roomTvTopic, TV_RESCREEN_CLOSE_CODE, type ClientEvent, type ServerEvent } from '../../contract';
import type { ServerFrame } from '../../contract/socket';
import type { TvReload, TvScreenState } from '../../contract/state';
import type { EncoreApp } from '../app';
import { hostNow, tapNamesTv } from '../rooms/room-gate';
import type { HubDeps } from '../realtime/hub';
import { handleTelemetry, onTvHello } from '../realtime/player';
import { clockFrame, pongFrame, serverNow } from '../realtime/tv-clock';
import { TvScreens } from '../rooms/tv-screens';
import { TV_RECONNECTING_MS, TvSeats, type SeatNotice } from '../rooms/tv-seat';
import type { Ws } from './socket-data';

type TvEvent = Extract<ClientEvent, { type: `tv:${string}` }>;

export function createTvChannel(app: EncoreApp) {
	const state = app.state;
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
	const tvSockets = new Map<number, Ws>();
	let nextTvKey = 0;
	// The room channel's hook: the seat moved, or its screen's gone window ran out, so phones' `tv.status` may have.
	let statusMayHaveMoved = () => {};
	// The room channel's hook: send a shut-out screen its snapshot (T-15), which says why.
	let tellShutOut = (_ws: Ws) => {};
	// The room channel's hook: a screen's own state moved (its `tv:audio`), so its `tv.status` and scene may have.
	let screenChanged = () => {};
	const reloadFrame = (r: TvReload) =>
		JSON.stringify({ t: 'event', e: { kind: 'tv.reload', ...r } } satisfies ServerFrame);
	function announceSeat(notices: SeatNotice[]): void {
		statusMayHaveMoved();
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
	// The seat's last `tv:caps` (D-37), kept the same way.
	let seatCaps: { key: number; canKey: boolean } | null = null;
	let capsChanged: (() => void) | undefined;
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
		remove: (id, by) => {
			const keys = tvScreens.socketsOf(app.activeRoomId, id);
			if (!keys.length) return 'unknown';
			if (id === tvSeats.roomTv(app.activeRoomId)) return 'is-tv';
			// A screen standing in for the room's TV: the seat waits for that TV again before it closes.
			announceSeat(tvSeats.release(app.activeRoomId, id));
			for (const k of keys) {
				const ws = tvSockets.get(k);
				if (!ws) continue;
				// D-47: the socket stays open and its snapshot says `removed`, naming who (T-15). It hears no room deltas
				// from here, only its own `tv.status`, and it leaves the list and frees its slot now.
				ws.data.shutOut = { status: 'removed', ...(by ? { by } : {}) };
				// Out of the seat and the list as if it had closed, so the seat moves on and the slot is free.
				announceSeat(tvSeats.disconnect(app.activeRoomId, k));
				tvScreens.disconnect(app.activeRoomId, k);
				tellShutOut(ws);
			}
			tvScreens.forget(app.activeRoomId, id);
			return 'ok';
		},
		reload: (id, by) => {
			const room = app.activeRoomId;
			const reload: TvReload = { id: crypto.randomUUID(), at: new Date(app.now()).toISOString(), by };
			const keys = tvScreens.socketsOf(room, id);
			if (keys.length) {
				for (const k of keys) tvSockets.get(k)?.send(reloadFrame(reload));
				return 'sent';
			}
			// D-47: a screen away tonight gets it when it next connects; one never seen is unknown.
			if (!tvScreens.known(room, id)) return 'unknown';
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
			const keys = tvScreens.socketsOf(app.activeRoomId, id);
			if (!keys.length) return 'unknown';
			if (keys.includes(tvSeats.holderKey(app.activeRoomId) ?? -1)) return 'is-tv';
			tvScreens.setShow(app.activeRoomId, id, show);
			announceShow(app.activeRoomId, id);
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
		/** D-37: can the room's TV change the key? Unknown until the seat's TV says (`tv:caps`). */
		canKey: (): boolean | undefined => {
			const key = tvSeats.holderKey(app.activeRoomId);
			return seatCaps && seatCaps.key === key ? seatCaps.canKey : undefined;
		},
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
			const show = screenId ? tvScreens.show(roomId, screenId) : 'everything';
			return {
				id: screenId,
				// shortcut: D-41 (ENC-API-141) owns the role; until then it follows what the screen shows (D-28).
				role: show === 'board' ? 'board' : show === 'words' ? 'words' : 'main',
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
			announceSeat(tvSeats.connect(ws.data.roomId, ws.data.tvKey, ws.data.tvId, ws.data.tvScreen));
			tvScreens.connect(ws.data.roomId, ws.data.tvKey, ws.data.tvId, ws.data.show);
			// The screen's layout, told on every connect. A screen opening into the seat shows the whole stage.
			if (seated(ws)) showEverythingOnSeat(ws.data.roomId, ws.data.tvKey);
			const screenId = tvScreens.screenOf(ws.data.roomId, ws.data.tvKey)!;
			// D-47: a reload asked for while it was away, once, before anything else it is sent.
			const reload = tvScreens.takeReload(ws.data.roomId, screenId);
			if (reload) ws.send(reloadFrame(reload));
			const shown = { type: 'tv:show', show: tvScreens.show(ws.data.roomId, screenId) } satisfies ServerEvent;
			ws.send(JSON.stringify(shown));
		},

		/** A reload's old page never talks again; another device that shares its storage id does. */
		heard(ws: Ws): void {
			if (ws.data.tvKey !== undefined) announceSeat(tvSeats.heard(ws.data.roomId!, ws.data.tvKey));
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
				case 'tv:claim':
					// Naming the room's TV asks `screens` and `skip` (D-02, `tapNamesTv`): with either locked by the room's
					// host the tap makes a stand-in.
					if (ws.data.tvKey !== undefined) {
						const names = tapNamesTv(hostNow(app, ws.data.roomId!), app.now());
						announceSeat(tvSeats.claim(ws.data.roomId!, ws.data.tvKey, names));
					}
					// The new seat is the TV now: a hold left waiting for one starts here, as on the seat's hello.
					if (seated(ws)) onTvHello(deps);
					break;
			}
			return true;
		},

		close(ws: Ws): void {
			if (ws.data.tvKey === undefined) return;
			tvSockets.delete(ws.data.tvKey);
			announceSeat(tvSeats.disconnect(ws.data.roomId!, ws.data.tvKey));
			tvScreens.disconnect(ws.data.roomId!, ws.data.tvKey);
			// No socket edge marks the gone window's end, so look again just after it.
			setTimeout(() => statusMayHaveMoved(), TV_RECONNECTING_MS + 50).unref?.();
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
