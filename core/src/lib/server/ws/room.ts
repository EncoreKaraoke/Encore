// What every phone and TV socket shares: the D-01 envelope (hello, hb, resync, cmd), the delta ring, the room
// broadcast as per-socket deltas with surprise redaction, and presence. See docs/SERVER.md#the-socket-protocol.

import type { Server } from 'bun';
import { graceMsOf, LEFT_CLOSE_CODE, type ServerEvent } from '../../contract';
import { parseClientFrame, type RoomNotice, type ServerFrame } from '../../contract/socket';
import type { Cheers, Delta, Phase, PhoneCheers, PhoneRoom, RoomSnapshot, TvSnapshot } from '../../contract/state';
import { buildHubDeps, forActor, serverHub, setPublish, type EncoreApp } from '../app';
import type { RoomOutbox } from '../ports/room-outbox';
import { guarded } from '../guarded';
import { createCheers } from '../realtime/cheers';
import {
	cheerCap,
	hasPendingSongs,
	locksEdge,
	onStageOf,
	sameMembership,
	songOverdueOf,
	tonightOf,
	youUpMissedOf,
	youUpPeople,
	youUpStart,
	type Membership
} from '../realtime/room-rules';
import { createRoomTv } from './room-tv';
import { phoneRoomOf, withoutEnd } from '../realtime/phone-view';
import { accountsOf } from '../singers/me';
import { createFrameCoalescer } from '../realtime/frame-coalescer';
import type { PhaseStep } from '../realtime/phases';
import type { PersonRef } from '../../contract/roles';
import { AWAY_AFTER_MS } from '../realtime/presence';
import { syncEvent, type HubDeps } from '../realtime/hub';

import { createRoomOps } from './room-ops';
import { callingNow, isResumed, leadInEndsAt, reconcileOnReady, resumeWait } from '../realtime/player';
import { warmLeadIn } from '../realtime/lead-in';
import { DeltaRing, SnapshotPacer } from '../realtime/ring';
import { deltasFor, diffSnapshots, phoneCheers } from '../realtime/room-diff';
import { buildRoomSnapshot, type Sync } from '../realtime/room-snapshot';
import { BEAT_REFRESH_MS, StageBeat } from '../realtime/beat';
import { StageLyrics } from '../realtime/stage-lyrics';
import { visualKey } from '../media/paths';
import { broadcastTopicFor, subscribeTopicFor, tvTopicFor } from '../realtime/room-scope';
import { SingerSockets } from '../realtime/singer-sockets';
import { keepSeatOrEnd, phoneCap } from '../singers/join';
import { featureForPhase } from '../crates/featured';
import { hiddenFrom, redactFor } from '../realtime/surprise';
import { previousCodeOf } from '../tv/tv-snapshot';
import { phaseAsk } from '../tv/holds';
import { nextPlayable } from '../rotation';
import type { FixtureTv } from '../fixture-tv';
import { diffTv } from '../tv/tv-diff';
import { createTvNotices } from '../tv/tv-notices';
import { sweepRoomCode } from '../rooms/code';
import { hostLocksOpen, hostNow } from '../rooms/room-gate';
import { inviteViews } from '../rooms/handover';
import { boxWarnings, forGuest } from '../checks/build';
import { recapNow } from '../nights/recap';
import { endAfterView, endedView, partyStarted, resumeNightEnd, settleEndAfter } from '../nights/night-end';
import { CHECKS_EVERY_MS } from '../checks/service';
import { showsStartIn, tvShowsIntroIn, type SocketData, type Ws } from './socket-data';
import type { TvChannel } from './tv';
import { servedBuild } from '../build-version';
import { failedTonight } from '../songs/failed-tonight';

// The grace clock starts when a singer's last pending song leaves the queue, so a queue change moves
// membership as surely as a socket closing. 20s balances timeliness against a per-tick scan.
const MEMBERSHIP_SWEEP_MS = 20_000;
// D-22's clock: a prompt's 1 min and a phase time land within this of their moment.
const PHASE_TICK_MS = 10_000;

export function createRoomChannel(app: EncoreApp, tv: TvChannel) {
	const state = app.state;

	// Every room broadcast, logged under one room-global rev for replay (D-01).
	// Each rev logs only the room-wide deltas (as a TV sees them, `me` left out), never the event that caused it.
	const ring = new DeltaRing<Delta[]>();
	// What the TV shows of each notice, for 5 s and across a reload (D-21).
	const tvNotices = createTvNotices(() => app.now());

	// A Leave reaches every socket of the leaver, not just the tab that asked (src/lib/server/realtime/singer-sockets.ts).
	const singerSockets = new SingerSockets<Ws>();
	const releaseSinger: RoomOutbox['releaseSinger'] = (singerId) => singerSockets.release(singerId);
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

	// Every phone and TV socket, so each gets the room as its viewer may see it (#1463).
	const roomSockets = new Set<Ws>();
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

	// D-26: the song on stage's beat, read once per song; it goes out with the next broadcast once it is in.
	const stageBeat = new StageBeat({
		read: async (id) => {
			const body = await app.mediaStore.get(visualKey(id));
			return body ? new Response(body).json() : null;
		},
		persist: (m) => app.media.upsert(m),
		ready: () => broadcast(null)
	});
	const stageLyrics = new StageLyrics(async (ref) => {
		const body = await app.mediaStore.get(ref);
		return body ? new Response(body).json() : null;
	});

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
	/** What every viewer's snapshot reads alike, read once per broadcast and shared by its sockets (#2315). */
	type RoomFacts = Omit<Parameters<typeof buildRoomSnapshot>[2], 'viewer'>;
	function roomFacts(): RoomFacts {
		const onStage = state.entries.find((e) => e.id === state.playback.currentEntryId);
		const onStageMedia = onStage ? app.mediaById.get(onStage.mediaId) : undefined;
		stageBeat.load(onStageMedia);
		stageLyrics.load(onStageMedia);
		// The totals and each phone's own songs (D-17). Away people are still in the room, so going away moves no recap
		// (one delta per here/away move, D-20).
		const recap = recapNow(app, membership.here.length + membership.away.length);
		// Read once per song per broadcast: every socket's view asks the same question.
		const failed = new Map<string, boolean>();
		const songFailed = (id: string) => failed.get(id) ?? failed.set(id, failedTonight(app, id)).get(id)!;
		// #5160: the box's whole line read once, on the first turn that asks.
		let ready: ReturnType<EncoreApp['workerHub']['readyIn']> | undefined;
		const readyOf = (id: string) => (ready ??= app.workerHub.readyIn()).get(id);
		const late = new Map<string, boolean>();
		const songOverdue = (id: string) =>
			late.get(id) ?? late.set(id, songOverdueOf(liveSteps(id), readyOf(id))).get(id)!;
		return {
			songFailed,
			songOverdue,
			songReadySec: (id) => readyOf(id)?.sec ?? null,
			roomId: app.activeRoomId,
			nightId: app.nights.nightOf(app.activeRoomId, app.now()),
			code: app.rooms.byId(app.activeRoomId)?.code ?? '',
			tvStatus: tv.status(),
			screens: app.screens?.screens() ?? [],
			canKey: tv.canKey(),
			keyUnmade: (id, key) => app.workerHub.keyUnmade(id, key),
			leadIn: leadInEndsAt({ state }) !== null,
			calling: callingNow(callDeps),
			now: app.now(),
			positionAt: state.positionAt,
			headRev: state.headRev,
			cheers: cheersNow(),
			awaySince: (id) => app.presence.awaySinceOf(id, app.now()),
			// A turn's row is written just after its handoff frame; recordTurn broadcasts again once it is.
			sungTonight: (id) => app.nights.finishedBy(id, () => app.singers.byId(id)?.personId ?? null),
			recap: recap.recap,
			tonight: recap.mine,
			cap: phoneCap(app),
			host: hostNow(app),
			phase: app.phases.view(),
			featuredCrateId: app.rooms.featured(app.activeRoomId).crateId,
			cratesRev: app.cratesRev ?? 0,
			boxAdmin: app.people.adminName(),
			handover: inviteViews(app),
			beat: (id, positionSec) => stageBeat.of(id, positionSec),
			// shortcut: no socket is an admin's until the admin channel (D-45, ENC-API-092), so every socket gets the
			// guest copy; the admin reads the details from GET /api/room/checks.
			checks: forGuest(app.checks.list()),
			boxWarnings: boxWarnings(app.checks.list(), { canMake: app.workerHub.canMake() }),
			ended: endedView(app),
			account: accountsOf(app, () => [...roomSockets].flatMap((ws) => (ws.data.singerId ? [ws.data.singerId] : []))),
			started: partyStarted(app),
			endAfter: endAfterView(app)
		};
	}

	/** The room as `viewer` may see it: today's state through the same redaction the old wire uses. A broadcast hands
	 *  every socket the same `facts`; a lone read (a hello, the TV page) reads its own. */
	function viewOf(viewer: string | undefined, sync: Sync, facts: RoomFacts = roomFacts()): RoomSnapshot {
		const seen = redactFor(sync, state.entries, viewer, app.mediaById)[0] as Sync;
		return buildRoomSnapshot(seen, state.playback, { ...facts, viewer });
	}
	/** Fixture builds only (#5184): singers whose phones don't hear the night end until their next API write, so a
	 *  probe can tap Leave on a phone that missed it. Only the fixture door (dev/fixture-route.ts, which only a fixture
	 *  build contains) fills it, so everywhere else it stays empty. */
	const endHeld = new Set<string>();
	const holdsEnd = (ws?: Ws) => !!ws?.data.singerId && endHeld.has(ws.data.singerId);
	/** The room a phone is sent (`phoneRoomOf`); a TV's keeps each burst's `by` for T-04's lane. */
	const asPhone = (room: RoomSnapshot, ws?: Ws): PhoneRoom =>
		phoneRoomOf(room, { isAdmin: ws?.data.isAdmin, endHeld: holdsEnd(ws) });
	const holdEnd: RoomOutbox['holdEnd'] = (singerId, held) => {
		if (held) endHeld.add(singerId);
		// Let through: the next broadcast's diff from the held view sends this phone what it missed.
		else if (endHeld.delete(singerId)) broadcast(null);
	};

	// The song on now's reactions (D-06). One tally for the room: a second tab of the same person adds nothing.
	const cheers = createCheers(() => app.now());
	const onStage = () => onStageOf(state.entries, state.playback);
	function cheersNow(): Cheers {
		const stage = onStage();
		return cheers.view(stage?.turnId ?? null, cheerCap(membership.here, stage));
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
	/** The "You're up" a (re)connected phone missed (`youUpMissedOf`), once per start. */
	function youUpMissed(ws: Ws): void {
		const turn = youUpMissedOf(state.entries, state.playback, ws.data);
		if (!turn) return;
		ws.data.youUpFor = turn.id;
		sendEvent(ws, { kind: 'turn.you-up', turnId: turn.id });
	}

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

	// Delete me mid-song: every screen's `cheers` stops naming them now, not when the song ends. A whole `queue:sync`,
	// re-diffed for every socket, which is what a room-wide re-read costs; Delete me is rare.
	const forgetCheerer: RoomOutbox['forgetCheerer'] = (keys) => {
		if (cheers.forget(keys)) broadcast(syncNow());
	};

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
			listOnline: () => membership.here,
			listAway: () => membership.away,
			tvConnected: tv.connected,
			...actorOf(undefined)
		});
		return ws ? forActor(app, roomDeps, actorOf(ws)) : roomDeps;
	}

	/** The missed revs as this viewer reads them, in ONE frame with this socket's `me` last (#5205): a frame each walked
	 *  the phone through a song already over, its singing screen and after-song included. */
	function replayTo(ws: Ws, missed: { rev: number; d: Delta[] }[], deps: HubDeps): void {
		const now = asPhone(viewOf(ws.data.singerId, syncEvent(state, deps)), ws);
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
						const was = callingNow(callDeps);
						ws.data.showsStart = frame.start === true;
						callTurned(was);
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
