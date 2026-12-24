// The room's ops (D-01 `cmd`): the op ledger and ack memo that make a resend safe, the per-singer rate limit, and each
// op's route (react, line, Undo, playback) inside one transaction. `room.ts` builds it once and hands it the room's
// broadcast and commit hooks (#5852). See docs/SERVER.md#the-socket-protocol.
import type { ServerEvent } from '../../contract';
import type { ErrorCode } from '../../contract/errors';
import type { PlaybackOp, ReactOp, RoomOp, UndoToken } from '../../contract/ops';
import type { ClientFrame, RoomNotice, ServerFrame } from '../../contract/socket';
import type { EncoreApp, HubDepsActor } from '../app';
import { errorLine } from '../../error-report';
import {
	AckMemo,
	CHEER_TICK_MS,
	cheererOf,
	cheerOnce,
	createLineUndo,
	createPlayback,
	inIntro,
	isLineOp,
	onStageOf,
	OpLedger,
	openOpStores,
	personRefOf,
	reconcileOnReady,
	runLineCmd,
	undoPlanOf,
	type createCheers,
	type HubDeps,
	type LineOp,
	type StageBreaks
} from '../realtime';
import { OP_LEDGER_FILE } from '../db';
import { rememberedFor } from '../songs/remembered';
import { dirname, join } from 'node:path';
import { nightEndedFor } from '../singers/leave';
import type { createTvNotices } from '../tv/tv-notices';
import { AddressBucket } from '../people/accounts';
import type { Ws } from './socket-data';

const isPlaybackOp = (op: RoomOp): op is PlaybackOp => op.op.startsWith('play.');
/** Unreachable at run time too: `parseRoomOp` refuses an unknown op before a `cmd` gets here. */
function unrouted(op: never): never {
	throw new Error(`unrouted RoomOp: ${(op as RoomOp).op}`);
}

// #4664: each singer's `cmd` frames, a burst of 100 and then 10 a second, past any hand and a reconnect's replay of
// its offline ops; a flood hears `rate_limited`. Per singer, so one phone's flood costs no one else a tap.
const CMD_BURST = 100;
const CMD_REFILL_MS = 100;

/** What the room hands its ops: the socket send, the ring's rev, the TV's notices, the song's reactions and lines, and
 *  the broadcast and commit hooks (all `room.ts`'s own). */
export interface RoomOpsRoom {
	app: EncoreApp;
	send: (ws: Ws, f: ServerFrame) => void;
	ring: { readonly rev: number };
	tvNotices: ReturnType<typeof createTvNotices>;
	cheers: ReturnType<typeof createCheers>;
	onStage: () => ReturnType<typeof onStageOf>;
	breaksOf: StageBreaks;
	broadcast: (e: ServerEvent | null, o?: { cheered?: boolean }) => void;
	onCommit: (fn: () => void) => void;
	afterCommand: (fn: () => void) => void;
	roomChanged: (...notices: RoomNotice[]) => void;
	refreshMembership: () => void;
}

export function createRoomOps(room: RoomOpsRoom) {
	const { app, send, ring, tvNotices, cheers, onStage, broadcast, onCommit, afterCommand, roomChanged } = room;
	const { refreshMembership } = room;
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
	/** Refuses one op with its code, to its sender only. Logged at debug (#5755), so a run's core log says which code a
	 *  tap that changed nothing was sent. */
	function refuse(ws: Ws, opId: string, op: string, code: ErrorCode, detail?: Record<string, string>): void {
		console.debug(`[room:cmd] ${op} refused: ${code}`);
		send(ws, { t: 'reject', opId, code, ...(detail ? { detail } : {}) });
	}
	/** True when `opId` was acked before: its first answer is sent again and nothing is applied. */
	function replayed(ws: Ws, opId: string): boolean {
		const a = acks.get(opKey(ws, opId));
		if (a) send(ws, a);
		return !!a;
	}
	const lineUndo = createLineUndo(
		app.signer,
		() => app.now(),
		(undo) => state.onRollback(undo)
	);
	// #5676: a skip of a break checks the song on stage's lines, read when it reached the stage, and snaps to its beat.
	const playback = createPlayback(app.signer, () => app.now(), room.breaksOf);

	// NEW-08: the room hears the count once a second at most, however many cheers land (AT-CH-02). The first after a
	// quiet second goes out with its own command; the rest wait for the second's end.
	let cheersSentAt = -Infinity;
	let cheersTimer: ReturnType<typeof setTimeout> | null = null;
	function sendCheers(): void {
		cheersSentAt = app.now();
		if (cheers.publish()) broadcast(null, { cheered: true });
	}
	function cheersSoon(): void {
		if (cheersTimer) return;
		const wait = cheersSentAt + CHEER_TICK_MS - app.now();
		if (wait <= 0) return sendCheers();
		cheersTimer = setTimeout(() => {
			cheersTimer = null;
			sendCheers();
		}, wait);
	}

	/** One `react` op: refused with its code, or counted, acked, and in the room's next `cheers` delta. A resend gets
	 *  its first ack back, as a line op's does, rather than a second count. */
	function react(ws: Ws, opId: string, op: ReactOp): void {
		if (replayed(ws, opId)) return;
		const singer = ws.data.singerId ? app.singers.byId(ws.data.singerId) : null;
		// The count is room memory outside the line: it goes back if the command throws (#5721).
		state.onRollback(cheers.saved());
		const code = cheerOnce(
			cheers,
			op,
			{
				actorSingerId: singer?.id,
				onStage: onStage(),
				intro: inIntro({ state }, state.playback.currentEntryId),
				enabled: app.settings.getRoom(app.activeRoomId).tvReactions
			},
			singer ? cheererOf(singer) : null,
			(turnId, by, n) => app.nights.cheered(turnId, by, app.now(), n)
		);
		if (code) return refuse(ws, opId, op.op, code);
		// No event of its own: the broadcast carries the `cheers` delta, whose `recent` the TV's lane flies, and the
		// sender's new recent row (NEW-01, `room-fanout.ts`).
		cheersSoon();
		afterCommand(() => ackOnce(ws, opId));
	}
	/** One line op (D-04, D-11): the hub's apply, then its follow-ups, then the answer. */
	function lineCmd(ws: Ws, opId: string, op: LineOp, deps: HubDeps): void {
		if (replayed(ws, opId)) return;
		// Applied already, its answer no longer kept: re-acked with no second token.
		const fresh = !deps.hasOp?.(opId);
		const was = { entries: [...state.entries], nowTurnId: state.playback.currentEntryId, stage: state.stageTurns };
		const result = runLineCmd(opId, op, deps, { now: app.now(), rememberedKey, rememberedGuide });
		if (!result.ok) return refuse(ws, opId, op.op, result.code, result.detail);
		const singerId = ws.data.singerId;
		if (fresh && op.op === 'line.add' && op.playlistId && singerId) {
			const owner = { singerId, personId: app.singers.byId(singerId)?.personId ?? null };
			// The add has landed; a failed mark only leaves the list order as it was.
			try {
				app.playlists.markUsed(owner, op.playlistId, app.now());
			} catch {
				/* best effort */
			}
		}
		reconcileOnReady(deps);
		refreshMembership();
		const plan = fresh ? undoPlanOf(op, result, was.entries, ws.data.singerId) : null;
		const undo = plan ? lineUndo.tokenOfPlan(plan, was, ws.data.singerId!, state.entries, state.stageTurns) : undefined;
		// The sender's own change goes out with its ack, not a window later; everyone else still batches.
		afterCommand(() => {
			ws.data.frames?.flush();
			if (fresh) ackOnce(ws, opId, undo);
			else send(ws, { t: 'ack', opId, rev: ring.rev });
		});
	}
	/** `line.undo` (D-04): the inverse against the line as it is now, once. */
	function undoCmd(ws: Ws, opId: string, undo: UndoToken, deps: HubDeps): void {
		if (replayed(ws, opId)) return;
		if (deps.hasOp?.(opId)) return void send(ws, { t: 'ack', opId, rev: ring.rev });
		const result = undo.kind === 'skip' ? playback.undo(undo, opId, deps) : lineUndo.undo(undo, opId, deps);
		if (!result.ok) {
			const { detail } = result as { detail?: Record<string, string> };
			return refuse(ws, opId, 'line.undo', result.code, detail);
		}
		// The skip is taken back, so its band goes with it (T-06 §1, #5359), an outro skip's notice too (#5676).
		if (undo.kind === 'skip') {
			onCommit(() => (tvNotices.drop('notice.skip'), tvNotices.drop('notice.skipGap')));
			broadcast(null);
		}
		reconcileOnReady(deps);
		refreshMembership();
		afterCommand(() => {
			ws.data.frames?.flush();
			ackOnce(ws, opId);
		});
	}
	/** One playback op (D-05): applied once per `opId`, its notice to the room and the TV naming the turn it touched, and
	 *  a skip of someone else's song acked with its Undo. */
	function playbackCmd(ws: Ws, opId: string, op: PlaybackOp, deps: HubDeps): void {
		if (replayed(ws, opId)) return;
		if (deps.hasOp?.(opId)) return void send(ws, { t: 'ack', opId, rev: ring.rev });
		const result = playback.run(op, deps);
		if (!result.ok) return refuse(ws, opId, op.op, result.code, result.detail);
		deps.seenOp?.(opId);
		const by = app.singers.byId(ws.data.singerId!);
		if (result.notice && by)
			roomChanged({ ...result.notice, by: personRefOf(by), at: new Date(app.now()).toISOString() });
		// An intro or solo skip's Undo takes its notice with it, as an outro skip's does (#5676).
		if (op.op === 'play.seek' && op.undo) {
			onCommit(() => tvNotices.drop('notice.skipGap'));
			broadcast(null);
		}
		afterCommand(() => ackOnce(ws, opId, result.undo));
	}
	/** What this person (or singer) adds the song at (D-37, NEW-05): their saved setting, else their last finish. */
	const remembered = (singerId: string, songId: string) =>
		rememberedFor(app, { singerId, personId: app.singers.byId(singerId)?.personId ?? null })(songId);
	/** The key; 0 when none. */
	const rememberedKey = (singerId: string, songId: string): number => remembered(singerId, songId).keyShift;
	/** The guide; null when none (the room's default then applies). */
	const rememberedGuide = (singerId: string, songId: string): number | null => remembered(singerId, songId).guideLevel;

	return {
		/** The sender's own ledger hooks; with no socket, the room's own (a sync, a reconcile). */
		actorOf: (ws: Ws | undefined): HubDepsActor => ({
			actorSingerId: ws?.data.singerId,
			// An op whose command throws was never applied, so its resend applies it rather than reading as done (#5740).
			seenOp: (id) => {
				const key = opKey(ws, id);
				const seen = ops.record(key, ws?.data.singerId ?? '');
				if (!seen) state.onRollback(() => ops.forget(key));
				return seen;
			},
			// NON-recording, for the validation-failure re-ack path: a rejected op must not enter the
			// ledger, or its own resend would falsely re-ack.
			hasOp: (id) => ops.has(opKey(ws, id))
		}),

		/** Writes the op ledger's pending rows now: a graceful stop, right after the line's own flush (#5228). The
		 *  once-a-second cheers send is cleared too, so it never fires into a room that is shutting down. */
		flush: () => {
			if (cheersTimer) clearTimeout(cheersTimer);
			cheersTimer = null;
			opStores.flush();
		},

		/** One `cmd` frame: refused, or routed to its op inside one transaction. */
		cmd(ws: Ws, frame: Extract<ClientFrame, { t: 'cmd' }>, deps: HubDeps): void {
			// #4740: a socket held through End the night's close still carries last night's singer, who is not joined
			// tonight, as on HTTP. Join again gives the phone tonight's singer and a new socket.
			const me = ws.data.singerId ? app.singers.byId(ws.data.singerId) : null;
			if (me && nightEndedFor(app, me)) return refuse(ws, frame.opId, frame.op.op, 'not_joined');
			// A socket with no singer is refused `not_joined` by every op, so it needs no bucket of its own. A resend of an
			// op already acked costs no token: its op answers it from the memo, so a reconnect's replay is free.
			if (ws.data.singerId && !acks.get(opKey(ws, frame.opId)) && !cmdBucket.take(ws.data.singerId, app.now()))
				return refuse(ws, frame.opId, frame.op.op, 'rate_limited');
			const op = frame.op;
			try {
				// One transaction per command (#5428): its writes land together or not at all.
				state.atomically(() => {
					if (frame.nightId !== undefined && frame.nightId !== app.nights.nightOf(app.activeRoomId, app.now()))
						refuse(ws, frame.opId, op.op, 'room_ended');
					else if (op.op === 'react') react(ws, frame.opId, op);
					else if (isLineOp(op)) lineCmd(ws, frame.opId, op, deps);
					else if (op.op === 'line.undo') undoCmd(ws, frame.opId, op.undo, deps);
					else if (isPlaybackOp(op)) playbackCmd(ws, frame.opId, op, deps);
					// Every RoomOp is one of the above (#5053): a new one fails to compile here until it is routed.
					else unrouted(op);
				});
			} catch (err) {
				// #3808, #5428 slice 6: an op that threw part-way is rolled back, on disk and in the line's memory, and its
				// broadcast and ack were never sent, so no screen has anything to unlearn. Only its sender is told. Its
				// TV notices and phone events waited for the commit too (`onCommit`, `afterCommand`), and its cheer,
				// phase switch, TV cards and stage state went back with it (`state.onRollback`, #5725, #5727).
				console.error(`[room:cmd] ${frame.op.op} failed, rolled back: ${errorLine(err)}`);
				send(ws, { t: 'reject', opId: frame.opId, code: 'internal' });
			}
		}
	};
}
