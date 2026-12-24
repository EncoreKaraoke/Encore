// What every phone and TV socket shares: the D-01 envelope (hello, hb, resync, cmd) and the room broadcast as
// per-socket deltas with surprise redaction. Ops are `room-ops.ts`, presence `room-presence.ts`, the delta ring and
// its per-command hold `room-ring.ts`, what a viewer's room is `room-view.ts`, and the fan-out `room-fanout.ts`.
// See docs/SERVER.md#the-socket-protocol.

import type { Server } from 'bun';
import type { ServerEvent } from '../../contract';
import { parseClientFrame, type RoomNotice, type ServerFrame } from '../../contract/socket';
import type { SentCheer } from '../../contract/ops';
import type { Cheers, Phase } from '../../contract/state';
import { buildHubDeps, forActor, serverHub, setPublish, type EncoreApp } from '../app';
import type { RoomOutbox } from '../ports/room-outbox';
import { guarded } from '../guarded';
import {
	BEAT_REFRESH_MS,
	broadcastTopicFor,
	cheerCap,
	cheererOf,
	createCheers,
	createFrameCoalescer,
	onStageOf,
	reconcileOnReady,
	redactFor,
	resumeWait,
	SnapshotPacer,
	syncEvent,
	type HubDeps,
	type PhaseStep,
	type Sync
} from '../realtime';
import { createRoomTv } from './room-tv';
import type { PersonRef } from '../../contract/roles';

import { createRoomOps } from './room-ops';
import { createRoomPresence } from './room-presence';
import { createRoomRing } from './room-ring';
import { createRoomView } from './room-view';
import { createRoomFanout } from './room-fanout';
import { featureForPhase } from '../crates/featured';
import { previousCodeOf } from '../tv/tv-snapshot';
import { phaseAsk } from '../tv/holds';
import { createTvNotices } from '../tv/tv-notices';
import { resumeNightEnd, settleEndAfter } from '../nights/night-end';
import { CHECKS_EVERY_MS } from '../checks/service';
import { showsStartIn, tvShowsIntroIn, type SocketData, type Ws } from './socket-data';
import type { TvChannel } from './tv';

// The grace clock starts when a singer's last pending song leaves the queue, so a queue change moves
// membership as surely as a socket closing. 20s balances timeliness against a per-tick scan.
const MEMBERSHIP_SWEEP_MS = 20_000;
// D-22's clock: a prompt's 1 min and a phase time land within this of their moment.
const PHASE_TICK_MS = 10_000;

export function createRoomChannel(app: EncoreApp, tv: TvChannel) {
	const state = app.state;

	// What the TV shows of each notice, for 5 s and across a reload (D-21).
	const tvNotices = createTvNotices(() => app.now());

	// An event for one person's phones only, such as a host invite (D-02).
	// An event goes as the room's own do: after the command's broadcast, and after the socket's waiting deltas (#5731).
	const toSinger: RoomOutbox['toSinger'] = (singerId, frame) => {
		if (frame.t !== 'event') {
			for (const ws of singerSockets.of(singerId)) send(ws, frame);
			return;
		}
		afterCommand(() => {
			for (const ws of singerSockets.of(singerId)) sendEvent(ws, frame.e);
		});
	};
	// D-24: a removed singer's phones hear `room.removed-you` in a broadcast of its own, before the removal applies.
	const removing = new Map<string, PersonRef>();
	const removedYou: RoomOutbox['removedYou'] = (singerId, by) => {
		removing.set(singerId, by);
		try {
			broadcast(null);
		} finally {
			removing.delete(singerId);
		}
	};

	function redactedFor(ws: Ws, e: ServerEvent | null): ServerEvent[] {
		if (!e) return [];
		return redactFor(e, state.entries, ws.data.singerId, app.mediaById);
	}
	/** To one socket, as its viewer may see it: the only way a queue or song frame reaches a single client. */
	function sendTo(ws: Ws, e: ServerEvent): void {
		for (const f of redactedFor(ws, e)) ws.send(JSON.stringify(f));
	}
	const send = (ws: Ws, f: ServerFrame) => ws.send(JSON.stringify(f));
	/** An `event` frame: the deltas waiting in this socket's window go first, so it never lands before the room it
	 *  describes (#5731). */
	const sendEvent = (ws: Ws, e: Extract<ServerFrame, { t: 'event' }>['e']) => {
		ws.data.frames?.flush();
		send(ws, { t: 'event', e });
	};
	// The delta ring, one rev per command held for its commit, and a phone's replay (`room-ring.ts`).
	const { ring, broadcast, onCommit, afterCommand, replayTo } = createRoomRing({
		state,
		send,
		broadcastNow: (e, cheered) => fanout.broadcastNow(e, cheered),
		phoneNow: (ws, deps) => asPhone(viewOf(ws.data.singerId, syncEvent(state, deps)), ws),
		holdsEnd: (ws) => holdsEnd(ws)
	});

	// Who is in the room: its sockets, here and away, the quiet host's locks and T-03's call (`room-presence.ts`).
	const presence = createRoomPresence({ app, broadcast, roomChanged, sendEvent });
	const { sockets: roomSockets, singerSockets, releaseSinger, refreshMembership, youUpMissed } = presence;

	// What a viewer's room is: the facts every snapshot shares and the viewer's redaction (`room-view.ts`).
	const { stageBeat, stageLyrics, roomFacts, viewOf, asPhone, holdsEnd, holdEnd } = createRoomView({
		app,
		tv,
		presence,
		broadcast: () => broadcast(null),
		cheersNow: () => cheersNow(),
		sentCheers: (id) => sentCheers(id),
		liveSteps: (id) => liveSteps(id)
	});

	// The song on now's reactions (D-06). One tally for the room: a second tab of the same person adds nothing.
	const cheers = createCheers(() => app.now());
	const onStage = () => onStageOf(state.entries, state.playback);
	function cheersNow(): Cheers {
		const stage = onStage();
		return cheers.view(stage?.turnId ?? null, cheerCap(presence.membership().here, stage));
	}
	/** NEW-01: a singer's person's recent row, kept by the same key their cheers count under. */
	function sentCheers(singerId: string): SentCheer[] {
		const singer = app.singers.byId(singerId);
		return singer ? cheers.sentBy(cheererOf(singer).key) : [];
	}

	// The room's ops: the ledger, the acks and each op's route (`room-ops.ts`).
	const ops = createRoomOps({
		app,
		send,
		ring,
		tvNotices,
		cheers,
		onStage,
		// #5676: a skip of a break checks the song on stage's lines, read when it reached the stage, and snaps to its beat.
		breaksOf: (m) => {
			const lines = stageLyrics.spans(m);
			return lines && { lines, onsetsMs: stageBeat.onsetsMs(m.id) };
		},
		broadcast,
		onCommit,
		afterCommand,
		roomChanged,
		refreshMembership
	});

	// The room's hooks, built once (`depsOf`); nobody's per-socket values are in it.
	let roomDeps: HubDeps | null = null;
	const syncNow = (): Sync => syncEvent(state, depsOf(undefined));

	// The TV screens, their cards and T-05's making facts (`room-tv.ts`).
	const roomTv = createRoomTv({
		app,
		tv,
		tvNotices,
		broadcast: () => broadcast(null),
		reconcile: () => reconcileOnReady(depsOf(undefined))
	});
	const { holds, askFeatured, liveSteps, tvSnapshotOf, tvCards } = roomTv;

	// Who is sent the room and when: each rev's deltas, a socket's snapshot and the fixture door's room (`room-fanout.ts`).
	const fanout = createRoomFanout({
		app,
		tv,
		send,
		ring,
		presence,
		view: { stageBeat, roomFacts, viewOf, asPhone },
		roomTv,
		removing,
		cheersNow,
		sentCheers,
		syncNow,
		stageMoved: () => queueMicrotask(phaseTick)
	});
	const { snapshotTo, publishFixture, publishFixtureCheers } = fanout;

	// TV-41: `/tv`'s first paint is the snapshot this screen's socket would be sent, built the same way with no socket
	// (no key, so not the seat, and no shut-out), with the ring's epoch and rev for the store's newer-only rule.
	// A `?at=` page paints the fixture room the door just loaded, with its epoch and rev (D-32).
	const tvPageSnapshot: RoomOutbox['tvPageSnapshot'] = ({ tvId, joinOrigin, fixture }) => {
		const screen = { data: { role: 'tv', roomId: app.activeRoomId, tvId, joinOrigin } } as unknown as Ws;
		if (fixture)
			return { epoch: fixture.epoch, rev: fixture.rev, tv: tvSnapshotOf(screen, fixture.room, fixture.facts) };
		return { epoch: ring.epoch, rev: ring.rev, tv: tvSnapshotOf(screen, viewOf(undefined, syncNow())) };
	};

	// Delete me mid-song: every screen's `cheers` stops naming them now, not when the song ends. A whole `queue:sync`,
	// re-diffed for every socket, which is what a room-wide re-read costs; Delete me is rare.
	const forgetCheerer: RoomOutbox['forgetCheerer'] = (keys) => {
		if (cheers.forget(keys)) broadcast(syncNow());
	};

	/** D-19: once the struck old code's 10 minutes end, one broadcast takes it off the TVs, even in a quiet room. */
	const dropPreviousCode = guarded('room:previous-code', () => {
		if (previousCodeOf(app.rooms.codeState(app.activeRoomId), app.now())) return;
		if ([...roomSockets].some((ws) => ws.data.tv?.room.previousCode)) broadcast(null);
	});
	/** A room change only the D-01 wire carries (the opt-in host, D-02): its deltas once, then each notice to every
	 *  phone as an `event` frame, which bumps no rev. The TV's are held, and reach it as `tv.notice` in those deltas. */
	function roomChanged(...notices: RoomNotice[]): void {
		onCommit(() => {
			for (const notice of notices) tvNotices.add(notice);
		});
		settleEndAfter(app);
		broadcast(null);
		const topic = broadcastTopicFor(app.activeRoomId);
		afterCommand(() => {
			for (const notice of notices)
				for (const ws of roomSockets)
					if (ws.data.role !== 'tv' && ws.isSubscribed(topic)) sendEvent(ws, { kind: 'notice', notice });
		});
	}
	// D-11: a song that failed on stage is the TV's band alone (T-06), held for its 5 s like a notice; the phones have
	// their own (G-25's sheet, `fail.room`).
	const stageFailed: RoomOutbox['songFailed'] = (singer) => {
		onCommit(() => tvNotices.add({ key: 'fail.tv', by: singer }));
		broadcast(null);
	};

	/** A phase step (D-22): its `room.patch` once, a `notice.phase` when someone switched it by hand, and the prompt,
	 *  as an `event`, to the one person it asks. */
	function phaseChanged(step: PhaseStep, by?: PersonRef): void {
		if (!step.changed) return;
		if (step.switched) phaseCards(step.switched);
		const at = new Date(app.now()).toISOString();
		roomChanged(...(step.switched && by ? [{ key: 'notice.phase' as const, by, what: step.switched, at }] : []));
		const ask = step.prompt;
		if (ask)
			afterCommand(() => {
				for (const ws of roomSockets)
					if (ws.data.singerId === ask.askedOf.singerId)
						sendEvent(ws, { kind: 'phase.prompt', to: ask.to, switchesAt: ask.switchesAt });
			});
	}
	/** D-21: the room's TV shows a switch between songs for `phaseMs` (T-09), then any crate it featured (T-10). */
	function phaseCards(to: Phase): void {
		holds.ask(phaseAsk(fanout.tvView()?.room.phase, to));
		// A phase start features its linked crate (D-09), in the same room.patch, unless one is featured by hand.
		if (featureForPhase(app, to) && app.rooms.featured(app.activeRoomId).crateId) askFeatured();
	}
	// #5264: a switch held for the song applies as it ends, inside the hand-off, so its cards come before the next turn;
	// the hand-off's own publish carries the new phase.
	// A pick held for the song names its picker in `notice.phase` when it lands, as one between songs does (#5361).
	const songEnded = () => {
		// "Sam pressed play", "Sam paused" and "Sam restarted the song" are about the song that just ended: not over the
		// next intro. The Paused band reads `now`, not the notice, so dropping `notice.pause` hides nothing (#5803).
		onCommit(() => {
			tvNotices.drop('notice.play');
			tvNotices.drop('notice.pause');
			tvNotices.drop('notice.restart');
		});
		const by = app.phases.heldBy();
		const step = app.phases.songEnded();
		if (!step.switched) return;
		phaseCards(step.switched);
		if (!by) return;
		const notice = { key: 'notice.phase' as const, by, what: step.switched, at: new Date(app.now()).toISOString() };
		onCommit(() => tvNotices.add(notice));
		const topic = broadcastTopicFor(app.activeRoomId);
		// After the hand-off's broadcast, so a phone hears of the switch with the state it describes (#5721).
		afterCommand(() => {
			for (const ws of roomSockets)
				if (ws.data.role !== 'tv' && ws.isSubscribed(topic)) sendEvent(ws, { kind: 'notice', notice });
		});
	};
	// The clock's turn every 10 s, and at once when the stage changes: a due switch waits for the song to end.
	const phaseTick = guarded('room:phase', () => {
		const by = app.phases.heldBy();
		phaseChanged(app.phases.tick(), by ?? undefined);
	});

	const { actorOf } = ops;
	/** buildHubDeps (app.ts) wires every app-derived hook, once for the room; a frame swaps in only its sender. */
	function depsOf(ws: Ws | undefined): HubDeps {
		roomDeps ??= buildHubDeps(app, {
			// #3958: the one sink setPublish wraps, as HTTP's, so a socket command emptying the line refreshes Up for grabs.
			broadcast: (e) => app.publish(e),
			listOnline: () => presence.membership().here,
			listAway: () => presence.membership().away,
			tvConnected: tv.connected,
			...actorOf(undefined)
		});
		return ws ? forActor(app, roomDeps, actorOf(ws)) : roomDeps;
	}

	// The room's outbox (`ports/room-outbox.ts`): the SvelteKit route bundle shares the app INSTANCE via the
	// Symbol.for('encore.app') global but not this module's scope, so a route (/api/room/leave) reaches the sockets,
	// `membership` and the cards only through it. Anything that changes who is in the room without a socket edge has
	// to say so (`refreshMembership`), or the next hello reply is built from a cache that still lists them.
	app.outbox = {
		refreshMembership,
		releaseSinger,
		toSinger,
		removedYou,
		forgetCheerer,
		showsStart: (ids) => showsStartIn(roomSockets, ids),
		tvShowsIntro: () => tvShowsIntroIn(roomSockets),
		tvPageSnapshot,
		publishFixture,
		publishFixtureCheers,
		holdEnd,
		roomChanged,
		songFailed: stageFailed,
		phaseChanged,
		songEnded,
		...tvCards
	};

	return {
		broadcast,
		sendTo,
		refreshMembership,
		/** Sends what waits for this socket now: its own op's ack is in it, and
		 *  a row the singer just moved stays locked until that lands. Call it once the op's whole burst is published. */
		flushTo(ws: Ws): void {
			ws.data.frames?.flush();
		},

		/** Wired once the listener exists, so app-driven publishes start only then. */
		bind(_server: Server<SocketData>): void {
			fanout.seedTvView();
			// D-39: a published event is the line changing, so One more song's turn sung or gone moves the night on
			// first, before anyone is told. Here and in `roomChanged`, never in `broadcast`, which only reads (#3808).
			setPublish((e) => {
				settleEndAfter(app);
				broadcast(e);
			});
			// An End the night a restart cut short closes now, or waits out what is left of its Undo (D-23).
			resumeNightEnd(app);
			// A song's intro or a failed song's hold a restart cut short runs on, even in a room where nothing else
			// happens (#4087).
			resumeWait(serverHub(app));
			// An empty stage with a ready line: a T-09/T-10 card held it, and the card was lost with memory (#5378).
			if (!app.state.playback.currentEntryId) reconcileOnReady(depsOf(undefined));
			// A Delete history or Keep off whose night ended while the server was down drops its rows now (#2481).
			app.nights.settlePending(app.now());
			// The checks keep running all night (D-13); each rebuild pushes only what changed.
			const checkNow = () => void app.checks.refresh(app).catch(() => {});
			// D-13's `tv` check reads the room's TV, so it is rebuilt when that TV comes, goes or is renamed rather than at
			// the next timed check: until then C-08 drew a TV on the seat as Not connected (#2821).
			const tvOf = () => app.screens?.list().find((s) => s.isTv)?.name ?? null;
			let checkedTv = tvOf();
			// Phones' `tv.status` (D-21) and `room.patch { screens }` (D-41): one broadcast when either moved, none for an
			// edge that moved nothing (a drift report inside the same tenth).
			tv.onStatus(() => {
				if (tvOf() !== checkedTv) {
					checkedTv = tvOf();
					checkNow();
				}
				const tvView = fanout.tvView();
				if (!tvView) return;
				const screens = app.screens?.screens() ?? [];
				if (tvView.tv.status !== tv.status() || JSON.stringify(tvView.room.screens) !== JSON.stringify(screens))
					broadcast(null);
			});
			// A shut-out screen (T-15) is told why in one snapshot of its own; one let back in is told `ok` the same way.
			tv.onShutOut((ws) => snapshotTo(ws, depsOf(ws)));
			// D-37: `now.canKey` follows the room's TV; one broadcast when it says.
			tv.onCaps(() => broadcast(null));
			// D-47: a screen's own state moved (`tv:audio`): its `tv.status`, and the room's TV's scene, go out.
			tv.onScreenChange(() => broadcast(null));
			// #3808: each timer guarded, as the store's flush and the reaper are: a throw out of one is an uncaught
			// exception that stops the party.
			setInterval(guarded('room:membership', refreshMembership), MEMBERSHIP_SWEEP_MS).unref?.();
			setInterval(dropPreviousCode, MEMBERSHIP_SWEEP_MS).unref?.();
			setInterval(phaseTick, PHASE_TICK_MS).unref?.();
			checkNow();
			setInterval(checkNow, CHECKS_EVERY_MS).unref?.();
			// D-26: the onset window moves on each minute while a song plays, broadcast only when it has moved. Asked
			// every few seconds, so a new minute goes out soon after it starts, not up to a minute late.
			const beat = guarded('room:beat', () => {
				if (state.playback.isPlaying && stageBeat.moved(state.playback.positionSec)) broadcast(null);
			});
			setInterval(beat, BEAT_REFRESH_MS / 12).unref?.();
		},

		open(ws: Ws): void {
			ws.data.pacer = new SnapshotPacer(
				() => app.now(),
				(ms, run) => setTimeout(run, ms)
			);
			ws.data.frames = createFrameCoalescer((b) =>
				send(ws, { t: 'delta', epoch: ring.epoch, from: b.from, rev: b.rev, d: b.d })
			);
		},

		join: presence.join,
		present: presence.present,

		depsFor: (ws: Ws) => depsOf(ws),

		/** Writes the op ledger's pending rows now: a graceful stop, right after the line's own flush (#5228). */
		flushOps: () => ops.flush(),

		/** The D-01 envelope (`t`), guarded before any field is read (API-02). False for a frame that is not one. */
		envelope(ws: Ws, decoded: unknown, deps: HubDeps): boolean {
			// Any frame is a beat (D-20): a phone quiet for 60 s on an open socket read away, and this brings it back.
			if (ws.data.singerId && app.presence.beat(ws.data.singerId, app.now())) refreshMembership();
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
					// D-37: a phone that shows Start, or a TV that shows the intro (T-03).
					{
						const was = presence.calling();
						ws.data.showsStart = frame.start === true;
						presence.callTurned(was);
					}
					pace(() => {
						// #3901: a phone holding another singer's room (or none) is sent this one whole, whatever its rev.
						const stranger = ws.data.role === 'phone' && (frame.viewer ?? '') !== (ws.data.singerId ?? '');
						const answer = stranger ? { kind: 'snapshot' as const } : ring.answer(frame.epoch, frame.rev);
						// The ring logs the phones' deltas, so a TV behind is rebuilt whole (TV-44).
						if (answer.kind === 'snapshot' || (answer.kind === 'replay' && ws.data.role === 'tv')) snapshotTo(ws, deps);
						else if (answer.kind === 'replay') replayTo(ws, answer.missed, deps);
						if (answer.kind === 'none') {
							const room = viewOf(ws.data.singerId, syncEvent(state, deps));
							ws.data.view = ws.data.role === 'tv' ? room : asPhone(room, ws);
							if (ws.data.role === 'tv') ws.data.tv = tvSnapshotOf(ws, room);
							// #5205: nothing missed, said, so the phone's "Connected again" waits for an answer as after a replay,
							// and the TV's T-16 leaves on it (§5, #4954).
							send(ws, { t: 'delta', epoch: ring.epoch, from: frame.rev!, rev: frame.rev!, d: [] });
						}
						youUpMissed(ws);
					});
					break;
				case 'resync':
					pace(() => {
						snapshotTo(ws, deps);
						youUpMissed(ws);
					});
					break;
				case 'hb':
					send(ws, frame.t0 === undefined ? { t: 'hb' } : { t: 'hb', t0: frame.t0, at: app.now() });
					break;
				case 'cmd':
					ops.cmd(ws, frame, deps);
					return true;
			}
			// On `hb` too, so a screen that took the seat while connected still starts a waiting hold.
			tv.greeted(ws, deps);
			return true;
		},

		close(ws: Ws): void {
			ws.data.frames?.clear();
			presence.close(ws);
		}
	};
}
