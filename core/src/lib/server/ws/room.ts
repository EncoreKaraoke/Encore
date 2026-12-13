// What every phone and TV socket shares: the D-01 envelope (hello, hb, resync, cmd), the delta ring, the room
// broadcast as per-socket deltas with surprise redaction, and presence. See docs/SERVER.md#the-socket-protocol.

import type { Server } from 'bun';
import { graceMsOf, inLine, isWaiting, LEFT_CLOSE_CODE, type ServerEvent } from '../../contract';
import type { PlaybackOp, ReactOp, RoomOp, UndoToken } from '../../contract/ops';
import { parseClientFrame, type RoomNotice, type ServerFrame } from '../../contract/socket';
import type {
	Cheers,
	Delta,
	JobType as StepJob,
	Phase,
	PhoneCheers,
	PhoneRoom,
	RoomSnapshot,
	TvSnapshot
} from '../../contract/state';
import { buildHubDeps, serverHub, setPublish, type EncoreApp } from '../app';
import { guarded } from '../guarded';
import { stageHeld } from '../nights/night-end';
import { errorLine } from '../../error-report';
import { createCheers, reactRefusal, type Cheerer } from '../realtime/cheers';
import { accountsOf } from '../singers/me';
import { createFrameCoalescer } from '../realtime/frame-coalescer';
import type { PhaseStep } from '../realtime/phases';
import type { PersonRef } from '../../contract/roles';
import { AckMemo, OpLedger } from '../realtime/op-ledger';
import { openOpStores } from '../realtime/op-store';
import { OP_LEDGER_FILE } from '../db';
import { dirname, join } from 'node:path';
import { AWAY_AFTER_MS } from '../realtime/presence';
import { syncEvent, type HubDeps } from '../realtime/hub';
import { isLineOp, runLineCmd, type LineOp } from '../realtime/line-cmd';
import { createLineUndo, type UndoableOp } from '../realtime/line-undo';

const isPlaybackOp = (op: RoomOp): op is PlaybackOp => op.op.startsWith('play.');
/** Unreachable at run time too: `parseRoomOp` refuses an unknown op before a `cmd` gets here. */
function unrouted(op: never): never {
	throw new Error(`unrouted RoomOp: ${(op as RoomOp).op}`);
}

/** The line ops whose ack carries an Undo (D-04, D-38). */
const UNDOABLE: ReadonlySet<string> = new Set<UndoableOp>([
	'line.move',
	'line.remove',
	'line.play-next',
	'line.move-mine',
	'line.swap',
	// #5131: Wait a turn on a waiting turn. In its intro it is Move us later, whose token is `introLaterToken`.
	'line.let-others-first'
]);
import { createPlayback } from '../realtime/playback-cmd';
import { inIntro, isResumed, leadInEndsAt, reconcileOnReady, resumeWait } from '../realtime/player';
import { warmLeadIn } from '../realtime/lead-in';
import { DeltaRing, SnapshotPacer } from '../realtime/ring';
import { deltasFor, diffSnapshots, phoneCheers } from '../realtime/room-diff';
import { buildRoomSnapshot, type Sync } from '../realtime/room-snapshot';
import { BEAT_REFRESH_MS, StageBeat } from '../realtime/beat';
import { visualKey } from '../media/paths';
import { broadcastTopicFor, subscribeTopicFor, tvTopicFor } from '../realtime/room-scope';
import { SingerSockets } from '../realtime/singer-sockets';
import { keepSeatOrEnd, phoneCap } from '../singers/join';
import { nightEndedFor } from '../singers/leave';
import { featureForPhase } from '../crates/featured';
import { hiddenFrom, redactFor } from '../realtime/surprise';
import { liveJoinOrigin, typedOrigin } from '../public-origin';
import { buildTvSnapshot, previousCodeOf, stageMediaOf, TV_TIMINGS, tvIdeasOf } from '../tv/tv-snapshot';
import { phaseAsk, TvHolds } from '../tv/holds';
import { nextPlayable } from '../rotation';
import { FAILED_HOLD_MS, makingOverdue, makingSteps, type MakingFacts } from '../tv/making';
import { typicalMinutes } from '../checks/facts';
import type { JobStatus } from '../../contract/core/types';
import { FIXTURE_STAGE_AUDIO, fixtureIdeasOf, type FixtureTv, type FixtureTvFacts } from '../fixture-tv';
import { tvExtrasOf } from '../tv-extras';
import { tvFeaturedCrate } from '../tv/featured';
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
import { AddressBucket } from '../people/accounts';
import { failedTonight } from '../songs/failed-tonight';

// The grace clock starts when a singer's last pending song leaves the queue, so a queue change moves
// membership as surely as a socket closing. 20s balances timeliness against a per-tick scan.
const MEMBERSHIP_SWEEP_MS = 20_000;
// D-22's clock: a prompt's 1 min and a phase time land within this of their moment.
const PHASE_TICK_MS = 10_000;
// #4664: each singer's `cmd` frames, a burst of 100 and then 10 a second, past any hand and a reconnect's replay of
// its offline ops; a flood hears `rate_limited`. Per singer, so one phone's flood costs no one else a tap.
const CMD_BURST = 100;
const CMD_REFILL_MS = 100;

export function createRoomChannel(app: EncoreApp, tv: TvChannel) {
	const state = app.state;

	// Dedupes resent client ops across reconnects for 10 min, so a retry never double-applies (D-20). On disk, so a
	// restart keeps the 10 min: a phone resends an op it heard no answer to after core restarts (#5228).
	// Beside the room's own database, so an ephemeral or in-memory core keeps it in memory too.
	const dbFile = (app.db as { $client?: { filename?: string } } | undefined)?.$client?.filename;
	// An op's row is written after the line's pending write, so a restart re-acks only a change it kept (#5278).
	const opStores = openOpStores(
		!dbFile || dbFile === ':memory:' ? ':memory:' : join(dirname(dbFile), OP_LEDGER_FILE),
		undefined,
		() => state.flushPending()
	);
	const ops = new OpLedger(() => app.now(), opStores.op);
	// D-08 (R3): and a replay of an applied op gets its first ack back, the same `rev` and Undo token. Its `rev` may
	// be the old core's; a phone settles the op on its `opId` alone. An ack read back after a restart has no Undo: the
	// token was signed by the old process's key, so it could only answer "Too late to undo" (#5278).
	type Ack = { t: 'ack'; opId: string; rev: number; undo?: UndoToken };
	const acks = new AckMemo<Ack>(
		() => app.now(),
		opStores.ack,
		({ undo: _, ...ack }) => ack
	);
	const cmdBucket = new AddressBucket(CMD_BURST, CMD_REFILL_MS);
	/** The memo's and the ledger's key: an `opId` names one singer's own op in this room, never another phone's. The
	 *  singer is the socket's own, never a frame's. */
	const opKey = (ws: Ws | undefined, opId: string) => JSON.stringify([app.activeRoomId, ws?.data.singerId ?? '', opId]);
	/** Acks an applied op and remembers the answer for its replays. */
	function ackOnce(ws: Ws, opId: string, undo?: UndoToken): void {
		const a: Ack = { t: 'ack', opId, rev: ring.rev, ...(undo ? { undo } : {}) };
		acks.set(opKey(ws, opId), a, ws.data.singerId ?? '');
		send(ws, a);
	}
	/** True when `opId` was acked before: its first answer is sent again and nothing is applied. */
	function replayed(ws: Ws, opId: string): boolean {
		const a = acks.get(opKey(ws, opId));
		if (a) send(ws, a);
		return !!a;
	}
	const lineUndo = createLineUndo(app.signer, () => app.now());
	const playback = createPlayback(app.signer, () => app.now());

	// Every room broadcast, logged under one room-global rev for replay (D-01).
	// Each rev logs only the room-wide deltas (as a TV sees them, `me` left out), never the event that caused it.
	const ring = new DeltaRing<Delta[]>();
	// What the TV shows of each notice, for 5 s and across a reload (D-21).
	const tvNotices = createTvNotices(() => app.now());

	// A Leave reaches every socket of the leaver, not just the tab that asked (src/lib/server/realtime/singer-sockets.ts).
	const singerSockets = new SingerSockets<Ws>();
	app.releaseSinger = (singerId) => singerSockets.release(singerId);
	// An event for one person's phones only, such as a host invite (D-02).
	app.toSinger = (singerId, frame) => {
		for (const ws of singerSockets.of(singerId)) send(ws, frame);
	};
	// D-24: a removed singer's phones hear `room.removed-you` in a broadcast of its own, before the removal applies.
	const removing = new Map<string, PersonRef>();
	app.removedYou = (singerId, by) => {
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

	/** What every viewer's snapshot reads alike, read once per broadcast and shared by its sockets (#2315). */
	type RoomFacts = Omit<Parameters<typeof buildRoomSnapshot>[2], 'viewer'>;
	function roomFacts(): RoomFacts {
		const onStage = state.entries.find((e) => e.id === state.playback.currentEntryId);
		stageBeat.load(onStage ? app.mediaById.get(onStage.mediaId) : undefined);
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
			late.get(id) ?? late.set(id, makingOverdue(liveSteps(id)) || readyOf(id)?.overdue === true).get(id)!;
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
			leadIn: leadInEndsAt({ state }) !== null,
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
	/** The room a phone is sent: its cheers name no one (#4308). A TV's keeps each burst's `by` for T-04's lane. A
	 *  phone the end is held from reads the night as going on. The admin's own phone reads `me.isAdmin` (#5274). */
	const asPhone = (room: RoomSnapshot, ws?: Ws): PhoneRoom => {
		const me = ws?.data.isAdmin ? { ...room.me, isAdmin: true } : room.me;
		const phone = { ...room, me, cheers: phoneCheers(room.cheers) };
		return holdsEnd(ws) && phone.room.ended ? { ...phone, room: { ...phone.room, ended: null } } : phone;
	};
	/** The logged deltas without the end, for a phone it is held from. */
	const withoutEnd = (d: Delta[]): Delta[] =>
		d.flatMap((x): Delta[] => {
			if (x.type === 'room.ended') return [];
			if (x.type !== 'room.patch' || !('ended' in x.patch)) return [x];
			const { ended: _held, ...patch } = x.patch;
			return Object.keys(patch).length ? [{ ...x, patch }] : [];
		});
	app.holdEnd = (singerId, held) => {
		if (held) endHeld.add(singerId);
		// Let through: the next broadcast's diff from the held view sends this phone what it missed.
		else if (endHeld.delete(singerId)) broadcast(null);
	};

	// The song on now's reactions (D-06). One tally for the room: a second tab of the same person adds nothing.
	const cheers = createCheers(() => app.now());
	function onStage(): { turnId: string; singerIds: string[] } | null {
		const current = state.entries.find((e) => e.id === state.playback.currentEntryId);
		if (!current) return null;
		// A joined duet partner is on stage too (D-07): neither cheers it, and neither counts toward the cap.
		const partner = current.duet?.state === 'joined' ? current.partnerId : null;
		return { turnId: current.id, singerIds: partner ? [current.singerId, partner] : [current.singerId] };
	}
	/** Capped at the people here who are not singing (party.js `cap()`). */
	function cheersNow(): Cheers {
		const stage = onStage();
		const cap = membership.here.filter((id) => !stage?.singerIds.includes(id)).length;
		return cheers.view(stage?.turnId ?? null, cap);
	}

	/** One `react` op: refused with its code, or counted, broadcast as a `cheers` delta and acked. A resend gets its
	 *  first ack back, as a line op's does, rather than a second count or a `cooldown`. */
	function react(ws: Ws, opId: string, op: ReactOp): void {
		if (replayed(ws, opId)) return;
		const singer = ws.data.singerId ? app.singers.byId(ws.data.singerId) : null;
		const code =
			reactRefusal(op.turnId, {
				actorSingerId: singer?.id,
				onStage: onStage(),
				intro: inIntro({ state }, state.playback.currentEntryId),
				enabled: app.settings.getRoom(app.activeRoomId).tvReactions
			}) ?? (cheers.react(op.turnId, cheererOf(singer!), op.kind) === 'cooldown' ? 'cooldown' : null);
		if (code) return void send(ws, { t: 'reject', opId, code });
		app.nights.cheered(op.turnId, cheererOf(singer!).key, app.now());
		// No event of its own: the broadcast carries the `cheers` delta, whose `recent` the TV's lane flies.
		broadcast(null, { cheered: true });
		ackOnce(ws, opId);
	}
	/** One line op (D-04, D-11): the hub's apply, then its follow-ups, then the answer. */
	function lineCmd(ws: Ws, opId: string, op: LineOp, deps: HubDeps): void {
		if (replayed(ws, opId)) return;
		// Applied already, its answer no longer kept: re-acked with no second token.
		const fresh = !deps.hasOp?.(opId);
		const was = { entries: [...state.entries], nowTurnId: state.playback.currentEntryId, stage: state.stageTurns };
		const result = runLineCmd(opId, op, deps, { now: app.now(), rememberedKey, rememberedGuide });
		if (!result.ok)
			return void send(ws, {
				t: 'reject',
				opId,
				code: result.code,
				...(result.detail ? { detail: result.detail } : {})
			});
		reconcileOnReady(deps);
		refreshMembership();
		const undoable = UNDOABLE.has(op.op) && result.moved !== false && !result.letThrough && 'turnId' in op;
		// A step-out's one token is keyed on the first turn it took out (D-37).
		const firstOut =
			op.op === 'line.step-out' ? was.entries.find((e) => e.singerId === ws.data.singerId && inLine(e)) : null;
		const undo = !fresh
			? undefined
			: undoable
				? lineUndo.tokenFor(op.op as UndoableOp, op.turnId, was, ws.data.singerId!, state.entries)
				: firstOut
					? lineUndo.tokenFor('line.step-out', firstOut.id, was, ws.data.singerId!)
					: result.letThrough && 'turnId' in op
						? // D-37: Move us later's own Undo (kind 'move'), valid while the turn let through is in its intro.
							lineUndo.introLaterToken(op.turnId, result.letThrough, state.stageTurns, ws.data.singerId!)
						: undefined;
		// The sender's own change goes out with its ack, not a window later; everyone else still batches.
		ws.data.frames?.flush();
		if (fresh) ackOnce(ws, opId, undo);
		else send(ws, { t: 'ack', opId, rev: ring.rev });
	}
	/** `line.undo` (D-04): the inverse against the line as it is now, once. */
	function undoCmd(ws: Ws, opId: string, undo: UndoToken, deps: HubDeps): void {
		if (replayed(ws, opId)) return;
		if (deps.hasOp?.(opId)) return void send(ws, { t: 'ack', opId, rev: ring.rev });
		const result = undo.kind === 'skip' ? playback.undo(undo, opId, deps) : lineUndo.undo(undo, opId, deps);
		if (!result.ok) {
			const { detail } = result as { detail?: Record<string, string> };
			return void send(ws, { t: 'reject', opId, code: result.code, ...(detail ? { detail } : {}) });
		}
		// The skip is taken back, so its band goes with it (T-06 §1, #5359).
		if (undo.kind === 'skip') {
			tvNotices.drop('notice.skip');
			broadcast(null);
		}
		reconcileOnReady(deps);
		refreshMembership();
		ws.data.frames?.flush();
		ackOnce(ws, opId);
	}
	/** One playback op (D-05): applied once per `opId`, its notice to the room and the TV naming the turn it touched, and
	 *  a skip of someone else's song acked with its Undo. */
	function playbackCmd(ws: Ws, opId: string, op: PlaybackOp, deps: HubDeps): void {
		if (replayed(ws, opId)) return;
		if (deps.hasOp?.(opId)) return void send(ws, { t: 'ack', opId, rev: ring.rev });
		const result = playback.run(op, deps);
		if (!result.ok)
			return void send(ws, {
				t: 'reject',
				opId,
				code: result.code,
				...(result.detail ? { detail: result.detail } : {})
			});
		deps.seenOp?.(opId);
		const by = app.singers.byId(ws.data.singerId!);
		if (result.notice && by) {
			const who: PersonRef = by.personId ? { singerId: by.id, personId: by.personId } : { singerId: by.id };
			roomChanged({ ...result.notice, by: who, at: new Date(app.now()).toISOString() });
		}
		ackOnce(ws, opId, result.undo);
	}
	/** This person's (or singer's) newest finished performance of the song (D-37's "remembered per song"). */
	function lastSung(singerId: string, songId: string) {
		const owner = { singerId, personId: app.singers.byId(singerId)?.personId ?? null };
		return app.nights.turnsFor(owner).findLast((t) => t.mediaId === songId && t.end === 'finished');
	}
	/** The key the singer last finished this song in; 0 when none. */
	const rememberedKey = (singerId: string, songId: string): number => lastSung(singerId, songId)?.keyShift ?? 0;
	/** The guide they last finished it with; null when none (the room's default then applies). */
	const rememberedGuide = (singerId: string, songId: string): number | null =>
		lastSung(singerId, songId)?.guideLevel ?? null;
	function cheererOf(s: NonNullable<ReturnType<typeof app.singers.byId>>): Cheerer {
		const by = s.personId ? { singerId: s.id, personId: s.personId } : { singerId: s.id };
		return { key: s.personId ?? s.id, by, firstName: s.displayName.split(/\s+/)[0] ?? s.displayName };
	}
	// The hooks a room-wide sync reads; nobody's per-socket values are in it.
	let roomDeps: HubDeps | null = null;
	const syncNow = (): Sync => syncEvent(state, (roomDeps ??= depsOf(undefined)));
	// The room as a TV sees it after the last broadcast: what the ring's deltas are taken from.
	let tvView: RoomSnapshot | null = null;
	/** The start `turn.you-up` was last sent for, so each start is told once. */
	let youUpSent: string | null = null;
	/** A phone of the turn's singer or joined partner (re)connected while that turn waits in its intro (#4628), or once
	 *  it plays or is paused (#5347: a phone away when it started): the one frame that takes it to /turn went to a
	 *  socket now gone, or to none, so this one is told, once per start. */
	function youUpMissed(ws: Ws): void {
		const { introUntil, currentEntryId, startedId } = state.playback;
		const id = introUntil || startedId === currentEntryId ? currentEntryId : null;
		const turn = id ? state.entries.find((x) => x.id === id) : undefined;
		const me = ws.data.singerId;
		if (!turn || !me || ws.data.role === 'tv' || ws.data.youUpFor === turn.id) return;
		if (turn.singerId !== me && turn.partnerId !== me) return;
		ws.data.youUpFor = turn.id;
		send(ws, { t: 'event', e: { kind: 'turn.you-up', turnId: turn.id } });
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

	// D-21: the between-songs cards (T-09, T-10, T-11) and the one timer that ends each, so the TV leaves it on time.
	const holds = new TvHolds(TV_TIMINGS);
	let holdTimer: ReturnType<typeof setTimeout> | undefined;
	// The last card's end starts the turn that waited for it (#5264); its publish broadcasts. Else one broadcast.
	const timedBroadcast = guarded('room:hold', () =>
		holds.due(app.now()) ? broadcast(null) : reconcileOnReady(depsOf(undefined))
	);
	const resync = guarded('room:resync', () => broadcast(null));
	// The crate the featured card was asked for: another taking its slot (the phase's, after an unfeature) gets no card.
	let cardCrate: string | null = null;
	/** The card on show now: none over a song; a featured card ends with its crate (D-09, DL-BLD-96, #5265). */
	function holdNow(room: RoomSnapshot, featured: string | undefined) {
		if (featured !== cardCrate) holds.drop('featured');
		return holds.at(app.now(), room.now === null, turnWaits());
	}
	/** A turn would start now, as `nextToStart` reads it, so a gap gets one card (#5264). While the stage is held
	 *  (before Start the party, inside End the night's Undo) none would, so the cards run back to back. */
	const turnWaits = () => !stageHeld(app) && nextPlayable(state.entries, app.mediaById).next !== null;
	/** T-10 for the crate featured now. */
	function askFeatured(): void {
		cardCrate = app.rooms.featured(app.activeRoomId).crateId;
		holds.ask({ kind: 'featured' });
	}
	/** After each broadcast: one more when the card on show ends, which shows the next or returns to the lobby, or
	 *  when T-08's window closes. */
	function armHold(): void {
		clearTimeout(holdTimer);
		const test = app.checks.testEndsAt();
		const ends = [holds.endsAt(), test !== null && test > app.now() ? test : null].filter((e) => e !== null);
		if (!ends.length) return;
		const end = Math.min(...ends);
		holdTimer = setTimeout(timedBroadcast, Math.max(0, end - app.now()) + 1);
		holdTimer.unref?.();
	}
	app.tvHold = (card) => (card.kind === 'featured' ? askFeatured() : holds.ask(card));
	app.tvHoldsClear = () => holds.clear();
	// Asked as a turn would start, on a clear stage: the gap's card shows from now, TV or none (#5264).
	app.tvCardsDue = () => (holds.at(app.now(), true, true), holds.due(app.now()));
	app.tvCardEnd = () => holds.end();

	/** `fixture`: a D-32 fixture room's own TV facts, which stand in for the box's (its code rotation, its start-up). */
	function tvSnapshotOf(ws: Ws, room: RoomSnapshot, fixture?: FixtureTvFacts): TvSnapshot {
		// A fixture room stands in for the box, so its screen is the room's TV: it plays, whoever holds the real seat.
		const own = fixture ? { ...tv.screenState(ws), copy: undefined } : tv.screenState(ws);
		const named = fixture?.role ? { ...own, role: fixture.role, name: 'Kitchen' } : own;
		const screen = fixture?.shutOut ? { ...named, ...fixture.shutOut } : named;
		const featuredCrate = fixture ? fixture.featuredCrate : tvFeaturedCrate(app);
		const previousCode = fixture
			? fixture.previousCode
			: previousCodeOf(app.rooms.codeState(app.activeRoomId), app.now());
		// A fixture room brings its own card and crate (T-09's and T-10's states); a real one asks the hub's.
		const hold = fixture ? (fixture.hold ?? null) : holdNow(room, featuredCrate?.id);
		// A fixture's song on stage plays on from when the fixture loaded (T-04). A `T-03/*` song's intro ends on its own
		// count, as the hub's does (D-37): from then it plays, so the stage takes it (#5352 holds a song still in its intro).
		const introOver =
			fixture?.introEndsAt !== undefined && room.now?.state === 'intro' && app.now() >= fixture.introEndsAt;
		const from = introOver ? fixture!.introEndsAt : fixture?.loadedAt;
		const staged =
			from && room.now
				? {
						...room,
						now: {
							...room.now,
							...(introOver && { state: 'playing' as const, startedAt: new Date(from).toISOString() }),
							positionAt: new Date(from).toISOString()
						}
					}
				: room;
		return buildTvSnapshot(staged, {
			now: app.now(),
			...(previousCode && { previousCode }),
			notices: fixture?.notices ?? tvNotices.live(),
			screen,
			// D-48: the box's extras for this screen; a fixture room's `?extras=` stands in for them (AR-49).
			extras: tvExtrasOf(app).effectiveFor(screen.id, fixture?.extras),
			...(featuredCrate && { featuredCrate }),
			// T-02's Up for grabs, the room's own pick; a fixture room's songs aren't the box's, so it offers its own
			// (#3855: every fixture lobby has ideas to review, as a live room does).
			ideas: fixture ? fixtureIdeasOf(room) : tvIdeasOf(app.upForGrabs?.(), (id) => app.mediaById.get(id)),
			// D-47: the T-07 scene mirrors a blocked sound on the room's TV only; a copy is muted anyway.
			scene: {
				audioBlocked: tv.seated(ws) && screen.audioBlocked,
				// T-08: the room's TV, while the test tone waits for its answer (D-13); a fixture room says so itself.
				testing: fixture ? !!fixture.testing : tv.seated(ws) && (app.checks.testEndsAt() ?? 0) > app.now(),
				...(fixture?.boxReady === false && { boxReady: false }),
				...(hold && { hold }),
				// T-03: the intro's countdown ends when the hub's does (D-37); a fixture room brings its own end.
				// DL-OWN-22: on the lead-in path the song already plays, and T-03 stays up until 2 s before its first line.
				introEndsAt: fixture ? (fixture.introEndsAt ?? null) : (state.playback.introUntil ?? leadInEndsAt({ state })),
				// #5355: a song left playing by End now keeps the stage up until it ends.
				...(!fixture && state.playback.isPlaying && { playing: true })
			},
			// T-02's last song (#5354): the hub's, or a fixture room's own.
			...(fixture
				? fixture.last && { payload: { last: fixture.last } }
				: app.lastSong && { payload: { last: app.lastSong } }),
			// T-11 and T-12 name tonight's singers whose phone has gone (#5356); a fixture room's people are its own.
			...(!fixture && { named: (id: string) => app.singers.byId(id) ?? undefined }),
			joinOrigin: liveJoinOrigin(ws.data.joinOrigin ?? ''),
			typed: typedOrigin,
			// A fixture's songs aren't the box's media; the door serves their lyrics (`fixtureLyricDoc`).
			stage: fixture
				? () => ({ stemsUrl: FIXTURE_STAGE_AUDIO, lyricsUrl: fixture.lyrics === false ? '' : 'fixture' })
				: (songId) => stageMediaOf(app.mediaById.get(songId), state.playback.bakedKey ?? 0),
			// T-05 reads the box's own jobs; a fixture room brings its own steps (`?state=T-05`), and without them no T-05.
			...(fixture ? fixture.making && { making: () => fixture.making! } : { making: makingFacts })
		});
	}

	/** Each readiness step's live job for the song, undefined where none runs. */
	function liveSteps(songId: string) {
		return (['fetch', 'stems', 'align'] as const).map((job) => app.jobs.findLive(songId, job));
	}

	/** T-05's step rows from the song's jobs (each step's live job, and the one that failed last), D-16's time, and when
	 *  the making failed. A failure still inside T-05's hold schedules the one republish that moves the TVs on. */
	function makingFacts(songId: string): MakingFacts {
		const live: Partial<Record<StepJob, JobStatus>> = {};
		const jobs = liveSteps(songId);
		for (const found of jobs) if (found) live[found.jobType as StepJob] = found.status;
		const overdue = makingOverdue(jobs);
		// `lastChainJob` reads only the three readiness steps; a step queued again is no longer failed.
		const last = app.jobs.lastChainJob(songId);
		const failed = last?.status === 'failed' && !live[last.jobType as StepJob] ? (last.jobType as StepJob) : null;
		if (failed) holdEnds(last!.updatedAt + FAILED_HOLD_MS, songId);
		const usuallyMin = typicalNow();
		return {
			steps: makingSteps(live, failed),
			...(usuallyMin !== null && { usuallyMin }),
			...(overdue && { overdue: true as const }),
			...(failed && { failedAt: last!.updatedAt })
		};
	}
	/** One republish when a failed step's hold ends, so the TVs leave T-05 for the lobby with nothing else moving, and
	 *  T-02 shows Couldn't play for the turn's singer (T-05 §1, #5005), as a song failing on stage does (T-06). */
	const failedHolds = new Set<number>();
	function holdEnds(at: number, songId: string): void {
		const ms = at - app.now();
		if (ms <= 0 || failedHolds.has(at)) return;
		failedHolds.add(at);
		setTimeout(
			guarded('room:failed-hold', () => {
				failedHolds.delete(at);
				const turn = state.entries.find((e) => e.mediaId === songId && isWaiting(e));
				if (turn) tvNotices.add({ key: 'fail.tv', by: { singerId: turn.singerId } });
				broadcast(null);
			}),
			ms + 50
		).unref?.();
	}
	/** D-16's typical time reads the attempt ledger; a TV snapshot is rebuilt on every change, so it is read once a
	 *  minute. */
	let typical: { at: number; min: number | null } | null = null;
	function typicalNow(): number | null {
		if (!typical || app.now() - typical.at >= 60_000) typical = { at: app.now(), min: typicalMinutes(app) };
		return typical.min;
	}

	// TV-41: `/tv`'s first paint is the snapshot this screen's socket would be sent, built the same way with no socket
	// (no key, so not the seat, and no shut-out), with the ring's epoch and rev for the store's newer-only rule.
	// A `?at=` page paints the fixture room the door just loaded, with its epoch and rev (D-32).
	app.tvPageSnapshot = ({ tvId, joinOrigin, fixture }) => {
		const screen = { data: { role: 'tv', roomId: app.activeRoomId, tvId, joinOrigin } } as unknown as Ws;
		if (fixture)
			return { epoch: fixture.epoch, rev: fixture.rev, tv: tvSnapshotOf(screen, fixture.room, fixture.facts) };
		return { epoch: ring.epoch, rev: ring.rev, tv: tvSnapshotOf(screen, viewOf(undefined, syncNow())) };
	};

	// D-32: the fixture door's room to every socket of the served room, a phone its RoomSnapshot and a TV its own
	// TvSnapshot. Neither socket's view moves: its next real frame is of another epoch, so the client resyncs, and a
	// phone and a TV are each sent this one again (`snapshotTo`). Only a fixture build loads one.
	let fixture: FixtureTv | null = null;
	app.publishFixture = (f) => {
		fixture = f;
		const { epoch, rev, room, facts } = f;
		const topic = broadcastTopicFor(app.activeRoomId);
		for (const ws of roomSockets)
			if (ws.isSubscribed(topic))
				sendSnapshot(ws, epoch, rev, ws.data.role === 'tv' ? tvSnapshotOf(ws, room, facts) : asPhone(room));
	};
	app.publishFixtureCheers = (epoch, rev, cheers) => {
		const frame = (c: PhoneCheers) => JSON.stringify({ t: 'delta', epoch, rev, d: [{ type: 'cheers', ...c }] });
		const [tvFrame, phoneFrame] = [frame(cheers), frame(phoneCheers(cheers))];
		const topic = broadcastTopicFor(app.activeRoomId);
		for (const ws of roomSockets) if (ws.isSubscribed(topic)) ws.send(ws.data.role === 'tv' ? tvFrame : phoneFrame);
	};

	// `here` holds a socket; `away` is in the room but unreachable, and is still counted.
	let membership = { here: [] as string[], away: [] as string[] };

	/** A singer holds a stake in the room while any entry of theirs is still waiting to be sung. */
	function hasPendingSongs(singerId: string): boolean {
		return state.entries.some((e) => e.singerId === singerId && (isWaiting(e) || e.status === 'playing'));
	}

	/** Driven by socket edges AND a timer, because "gone" is a function of elapsed time and no socket event
	 *  announces it. Comparing against the last broadcast keeps a quiet room's sweep silent. */
	function refreshMembership(): void {
		const all = app.presence.evaluate({
			now: app.now(),
			graceMs: graceMsOf(app.settings.getRoom(app.activeRoomId).presenceGraceMinutes),
			hasPendingSongs
		});
		// #4811: a phone online through End the night's close is not one of tonight's, as `roomMembership` reads it.
		const closed = app.nights.closedAt(app.activeRoomId);
		const tonight = (id: string) => closed === null || (app.singers.byId(id)?.joinedAt ?? closed) >= closed;
		const next = { here: all.here.filter(tonight), away: all.away.filter(tonight) };
		const same = next.here.join() === membership.here.join() && next.away.join() === membership.away.join();
		membership = { here: next.here, away: next.away };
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
		if (open === locksOpen) return;
		locksOpen = open;
		// The TV says "Room controls are open." only when something was locked.
		const locked = !!host && (host.all || host.locks.length > 0);
		if (open && locked) roomChanged({ key: 'notice.open', by: host.by, at: new Date(app.now()).toISOString() });
		else roomChanged();
	}

	// A hook for the same reason app.toWorker is one: the SvelteKit route bundle shares the app INSTANCE via
	// the Symbol.for('encore.app') global but not this module's scope, so a route (/api/room/leave) cannot reach
	// `membership` or the function above. Anything that changes who is in the room without a socket edge has to
	// say so, or the next hello reply is built from a cache that still lists them.
	app.refreshMembership = refreshMembership;
	app.showsStart = (ids) => showsStartIn(roomSockets, ids);
	app.tvShowsIntro = () => tvShowsIntroIn(roomSockets);
	// Delete me mid-song: every screen's `cheers` stops naming them now, not when the song ends. A whole `queue:sync`,
	// re-diffed for every socket, which is what a room-wide re-read costs; Delete me is rare.
	app.forgetCheerer = (keys) => {
		if (cheers.forget(keys)) broadcast(syncNow());
	};

	/** Every room event, as one logged rev: each socket gets the deltas from the room it last had, coalesced. `e` is
	 *  read only to tell a playback change. `cheered`: a reaction is all that moved, so when the room's only delta is
	 *  `cheers`, which every viewer's room shares, each phone is sent that row and its view takes the new cheers, no
	 *  rebuild (a reaction in a 30-phone room was 30 rooms built and diffed to send them one row). Nor is the room
	 *  read again: it is the one last sent with the new cheers, and a change no publish carried yet waits for the next
	 *  broadcast, as it would were no one cheering. */
	function broadcast(e: ServerEvent | null, { cheered = false }: { cheered?: boolean } = {}): void {
		const topic = broadcastTopicFor(app.activeRoomId);
		// The card on show as this broadcast begins: building the views below can run it out (#5475).
		const cardOnShow = holds.endsAt();
		const secret = hiddenFrom(state.entries, undefined).length > 0;
		// D-37: "You're up" when the turn's intro begins (its phone shows Start), or else when the TV starts the song
		// (`startedId`), once per turn; to every phone of its singer and of a joined partner
		// (`partnerId` is set only by an accept), never anyone else or the TV.
		// DL-OWN-22: a song on the lead-in path is in its intro for its singers too: their phone counts to its first line.
		const intro = state.playback.introUntil || leadInEndsAt({ state }) !== null;
		const started = (intro ? state.playback.currentEntryId : state.playback.startedId) ?? null;
		// A song a skip's Undo put back was told when it first started; the TV's confirm of it is not a new start.
		if (started && isResumed(state)) youUpSent = started;
		const upTurn = started && started !== youUpSent ? state.entries.find((x) => x.id === started) : undefined;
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
		// Kept through the gap between an intro's end and the TV's confirm; forgotten once another turn is on stage.
		if (started) youUpSent = started;
		else if (state.playback.currentEntryId !== youUpSent) youUpSent = null;
		const upTo = new Set(upTurn ? [upTurn.singerId, ...(upTurn.partnerId ? [upTurn.partnerId] : [])] : []);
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
		for (const notice of notices) tvNotices.add(notice);
		settleEndAfter(app);
		broadcast(null);
		const topic = broadcastTopicFor(app.activeRoomId);
		for (const notice of notices)
			for (const ws of roomSockets)
				if (ws.data.role !== 'tv' && ws.isSubscribed(topic)) send(ws, { t: 'event', e: { kind: 'notice', notice } });
	}
	app.roomChanged = roomChanged;
	// D-11: a song that failed on stage is the TV's band alone (T-06), held for its 5 s like a notice; the phones have
	// their own (G-25's sheet, `fail.room`).
	app.songFailed = (singer) => {
		tvNotices.add({ key: 'fail.tv', by: singer });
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
			for (const ws of roomSockets)
				if (ws.data.singerId === ask.askedOf.singerId)
					send(ws, { t: 'event', e: { kind: 'phase.prompt', to: ask.to, switchesAt: ask.switchesAt } });
	}
	app.phaseChanged = phaseChanged;
	/** D-21: the room's TV shows a switch between songs for `phaseMs` (T-09), then any crate it featured (T-10). */
	function phaseCards(to: Phase): void {
		holds.ask(phaseAsk(tvView?.room.phase, to));
		// A phase start features its linked crate (D-09), in the same room.patch, unless one is featured by hand.
		if (featureForPhase(app, to) && app.rooms.featured(app.activeRoomId).crateId) askFeatured();
	}
	// #5264: a switch held for the song applies as it ends, inside the hand-off, so its cards come before the next turn;
	// the hand-off's own publish carries the new phase.
	// A pick held for the song names its picker in `notice.phase` when it lands, as one between songs does (#5361).
	app.songEnded = () => {
		const by = app.phases.heldBy();
		const step = app.phases.songEnded();
		if (!step.switched) return;
		phaseCards(step.switched);
		if (!by) return;
		const notice = { key: 'notice.phase' as const, by, what: step.switched, at: new Date(app.now()).toISOString() };
		tvNotices.add(notice);
		const topic = broadcastTopicFor(app.activeRoomId);
		for (const ws of roomSockets)
			if (ws.data.role !== 'tv' && ws.isSubscribed(topic)) send(ws, { t: 'event', e: { kind: 'notice', notice } });
	};
	// The clock's turn every 10 s, and at once when the stage changes: a due switch waits for the song to end.
	const phaseTick = guarded('room:phase', () => {
		const by = app.phases.heldBy();
		phaseChanged(app.phases.tick(), by ?? undefined);
	});
	let stageSeen = state.playback.currentEntryId;

	/** buildHubDeps (app.ts) wires every app-derived hook; only per-socket values are supplied here. */
	function depsOf(ws: Ws | undefined): HubDeps {
		return buildHubDeps(app, {
			// #3958: the one sink setPublish wraps, as HTTP's, so a socket command emptying the line refreshes Up for grabs.
			broadcast: (e) => app.publish(e),
			actorSingerId: ws?.data.singerId,
			listOnline: () => membership.here,
			listAway: () => membership.away,
			seenOp: (id) => ops.record(opKey(ws, id), ws?.data.singerId ?? ''),
			// NON-recording, for the validation-failure re-ack path: a rejected op must not enter the
			// ledger, or its own resend would falsely re-ack.
			hasOp: (id) => ops.has(opKey(ws, id)),
			tvConnected: tv.connected
		});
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
		flushOps: () => opStores.flush(),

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
					ws.data.showsStart = frame.start === true;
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
							// #5205: nothing missed, said, so the phone's "Connected again" waits for an answer as after a replay.
							else send(ws, { t: 'delta', epoch: ring.epoch, from: frame.rev!, rev: frame.rev!, d: [] });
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
				case 'cmd': {
					// #4740: a socket held through End the night's close still carries last night's singer, who is not joined
					// tonight, as on HTTP. Join again gives the phone tonight's singer and a new socket.
					const me = ws.data.singerId ? app.singers.byId(ws.data.singerId) : null;
					if (me && nightEndedFor(app, me)) {
						send(ws, { t: 'reject', opId: frame.opId, code: 'not_joined' });
						return true;
					}
					// A socket with no singer is refused `not_joined` by every op, so it needs no bucket of its own. A resend of an
					// op already acked costs no token: its op answers it from the memo, so a reconnect's replay is free.
					if (ws.data.singerId && !acks.get(opKey(ws, frame.opId)) && !cmdBucket.take(ws.data.singerId, app.now())) {
						send(ws, { t: 'reject', opId: frame.opId, code: 'rate_limited' });
						return true;
					}
					try {
						if (frame.nightId !== undefined && frame.nightId !== app.nights.nightOf(app.activeRoomId, app.now()))
							send(ws, { t: 'reject', opId: frame.opId, code: 'room_ended' });
						else if (frame.op.op === 'react') react(ws, frame.opId, frame.op);
						else if (isLineOp(frame.op)) lineCmd(ws, frame.opId, frame.op, deps);
						else if (frame.op.op === 'line.undo') undoCmd(ws, frame.opId, frame.op.undo, deps);
						else if (isPlaybackOp(frame.op)) playbackCmd(ws, frame.opId, frame.op, deps);
						// Every RoomOp is one of the above (#5053): a new one fails to compile here until it is routed.
						else unrouted(frame.op);
					} catch (err) {
						// #3808: an op that threw part-way may have changed the room in memory. Its sender is told, and every
						// screen is sent the room as it now is, rather than staying behind until the next change.
						console.error(`[room:cmd] ${frame.op.op} failed, resyncing the room: ${errorLine(err)}`);
						send(ws, { t: 'reject', opId: frame.opId, code: 'internal' });
						resync();
					}
					return true;
				}
			}
			// On `hb` too, so a screen that took the seat while connected still starts a waiting hold.
			tv.greeted(ws, deps);
			return true;
		},

		close(ws: Ws): void {
			ws.data.frames?.clear();
			singerSockets.remove(ws);
			roomSockets.delete(ws);
			// The last socket closing marks AWAY after 60 s (D-20), not gone: chip, place and songs are kept. Expiry
			// to `gone` is the sweep's job. A socket released by a Leave has no singer by now, so it marks nothing.
			if (ws.data.singerId && app.presence.disconnect(ws.data.singerId, app.now()))
				setTimeout(guarded('room:membership', refreshMembership), AWAY_AFTER_MS).unref?.();
		}
	};
}
