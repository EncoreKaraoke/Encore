// What every phone and TV socket shares: the D-01 envelope (hello, hb, resync, cmd) and the room broadcast as
// per-socket deltas with surprise redaction. Ops are `room-ops.ts`, presence `room-presence.ts`, the delta ring and
// its per-command hold `room-ring.ts`, and what a viewer's room is `room-view.ts`.
// See docs/SERVER.md#the-socket-protocol.

import type { Server } from 'bun';
import type { ServerEvent } from '../../contract';
import { parseClientFrame, type RoomNotice, type ServerFrame } from '../../contract/socket';
import type { Cheers, Delta, Phase, PhoneCheers, PhoneRoom, RoomSnapshot, TvSnapshot } from '../../contract/state';
import { buildHubDeps, forActor, serverHub, setPublish, type EncoreApp } from '../app';
import type { RoomOutbox } from '../ports/room-outbox';
import { guarded } from '../guarded';
import {
	BEAT_REFRESH_MS,
	broadcastTopicFor,
	cheerCap,
	createCheers,
	createFrameCoalescer,
	deltasFor,
	diffSnapshots,
	hiddenFrom,
	isResumed,
	leadInEndsAt,
	onStageOf,
	phoneCheers,
	reconcileOnReady,
	redactFor,
	resumeWait,
	SnapshotPacer,
	syncEvent,
	warmLeadIn,
	youUpPeople,
	youUpStart,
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
import { featureForPhase } from '../crates/featured';
import { previousCodeOf } from '../tv/tv-snapshot';
import { phaseAsk } from '../tv/holds';
import { nextPlayable } from '../rotation';
import type { FixtureTv } from '../fixture-tv';
import { diffTv } from '../tv/tv-diff';
import { createTvNotices } from '../tv/tv-notices';
import { resumeNightEnd, settleEndAfter } from '../nights/night-end';
import { CHECKS_EVERY_MS } from '../checks/service';
import { showsStartIn, tvShowsIntroIn, type SocketData, type Ws } from './socket-data';
import type { TvChannel } from './tv';
import { servedBuild } from '../build-version';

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
	/** A TV's or a phone's snapshot, with the build core serves now, so a page on an older one moves at a quiet moment (#4133). */
	const sendSnapshot = (ws: Ws, epoch: string, rev: number, room: PhoneRoom | TvSnapshot) =>
		send(ws, { t: 'snapshot', epoch, rev, room, ...(servedBuild.version && { build: servedBuild.version }) });

	// The delta ring, one rev per command held for its commit, and a phone's replay (`room-ring.ts`).
	const { ring, broadcast, onCommit, afterCommand, replayTo } = createRoomRing({
		state,
		send,
		broadcastNow,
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
		liveSteps: (id) => liveSteps(id)
	});

	// The song on now's reactions (D-06). One tally for the room: a second tab of the same person adds nothing.
	const cheers = createCheers(() => app.now());
	const onStage = () => onStageOf(state.entries, state.playback);
	function cheersNow(): Cheers {
		const stage = onStage();
		return cheers.view(stage?.turnId ?? null, cheerCap(presence.membership().here, stage));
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
	// The room as a TV sees it after the last broadcast: what the ring's deltas are taken from.
	let tvView: RoomSnapshot | null = null;
	/** The start `turn.you-up` was last sent for, so each start is told once. */
	let youUpSent: string | null = null;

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

	// The TV screens, their cards and T-05's making facts (`room-tv.ts`).
	const { holds, timedBroadcast, turnWaits, askFeatured, armHold, liveSteps, tvSnapshotOf, tvCards } = createRoomTv({
		app,
		tv,
		tvNotices,
		broadcast: () => broadcast(null),
		reconcile: () => reconcileOnReady(depsOf(undefined))
	});

	// TV-41: `/tv`'s first paint is the snapshot this screen's socket would be sent, built the same way with no socket
	// (no key, so not the seat, and no shut-out), with the ring's epoch and rev for the store's newer-only rule.
	// A `?at=` page paints the fixture room the door just loaded, with its epoch and rev (D-32).
	const tvPageSnapshot: RoomOutbox['tvPageSnapshot'] = ({ tvId, joinOrigin, fixture }) => {
		const screen = { data: { role: 'tv', roomId: app.activeRoomId, tvId, joinOrigin } } as unknown as Ws;
		if (fixture)
			return { epoch: fixture.epoch, rev: fixture.rev, tv: tvSnapshotOf(screen, fixture.room, fixture.facts) };
		return { epoch: ring.epoch, rev: ring.rev, tv: tvSnapshotOf(screen, viewOf(undefined, syncNow())) };
	};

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

	// Delete me mid-song: every screen's `cheers` stops naming them now, not when the song ends. A whole `queue:sync`,
	// re-diffed for every socket, which is what a room-wide re-read costs; Delete me is rare.
	const forgetCheerer: RoomOutbox['forgetCheerer'] = (keys) => {
		if (cheers.forget(keys)) broadcast(syncNow());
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
			const next =
				ws.data.singerId === undefined
					? nextTv
					: cheersOnly && (quick || !ws.data.tv)
						? { ...ws.data.view, cheers: nextTv.cheers }
						: viewOf(ws.data.singerId, sync!, facts!);
			const seen = ws.data.tv ? next : asPhone(next, ws);
			const diff = ws.data.tv ? tvDeltas(ws, next) : cheersOnly ? phoneWide : diffSnapshots(ws.data.view, seen);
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
			queueMicrotask(phaseTick);
		}
	}
	/** D-19: once the struck old code's 10 minutes end, one broadcast takes it off the TVs, even in a quiet room. */
	const dropPreviousCode = guarded('room:previous-code', () => {
		if (previousCodeOf(app.rooms.codeState(app.activeRoomId), app.now())) return;
		if ([...roomSockets].some((ws) => ws.data.tv?.room.previousCode)) broadcast(null);
	});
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
		holds.ask(phaseAsk(tvView?.room.phase, to));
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
	let stageSeen = state.playback.currentEntryId;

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
			// The ring's deltas count from the room as it is now, so a replay across the first broadcast is whole.
			tvView = viewOf(undefined, syncNow());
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
