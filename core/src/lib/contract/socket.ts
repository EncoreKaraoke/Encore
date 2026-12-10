// The one socket protocol: hello, snapshot, deltas, commands and acks (03 §1.2, D-01), and the inbound guard
// every client frame passes (API-02). See docs/SERVER.md#the-socket-protocol.

import type { ErrorCode } from './errors';
import type { NoticeWireKey } from './notices';
import { parseRoomOp, type RoomOp, type UndoToken } from './ops';
import type { HostAnswer, AskTarget, PersonRef } from './roles';
import type { AdminDelta, AdminSnapshot, Delta, Phase, PhoneRoom, TvReload, TvSnapshot } from './state';

export type OpId = string;

/** The deltas a client can still be sent instead of a snapshot (API-04). */
export const RING_SIZE = 500;

/** D-45: the admin channel closes with this when its session ends or is revoked, and for nothing else. */
export const ADMIN_REFUSED_CLOSE_CODE = 4401;

/** The admin channel's frames (D-45). Its `rev` counts this channel's frames; `epoch` is the boot id. */
export type AdminFrame =
	| { t: 'snapshot'; epoch: string; rev: number; room: AdminSnapshot }
	| { t: 'delta'; epoch: string; from: number; rev: number; d: AdminDelta[] };

export type ClientFrame =
	// `start` (D-37): a phone shows the turn moment's Start, a TV shows the intro (T-03). A song waits in its intro for
	// Start only when its singer's phone and the room's TV both say so.
	// `viewer` (#3901): the singer a phone's held room is for, '' for none. A socket of another singer gets a snapshot.
	| { t: 'hello'; epoch?: string; rev?: number; start?: boolean; viewer?: string }
	/** `t0`: the page's clock when sent, echoed in the answer so the page can time core's clock (#3586). */
	| { t: 'hb'; t0?: number }
	| { t: 'resync' }
	// `nightId` (#4027): a queued op's night, on its replay; a night that has since ended refuses it `room_ended`.
	| { t: 'cmd'; opId: OpId; op: RoomOp; nightId?: string };

export interface RoomNotice {
	/** Each surface renders its own sentence from its catalogue (DL-BLD-25). */
	key: NoticeWireKey;
	by: PersonRef;
	what?: string;
	name?: string;
	turnId?: string;
	at: string;
}

// shortcut: the event kinds 03 names so far; each D-item adds its own when it lands.
export type RoomEvent =
	| { kind: 'notice'; notice: RoomNotice }
	| { kind: 'host.invite'; id: string; from: PersonRef; expiresAt: string }
	/** `reason: 'stale'`: the inviter left or stopped hosting (C-25's toast, #4941); none when they took it back. */
	| { kind: 'host.invite-cancelled'; id: string; reason?: 'stale'; from?: PersonRef }
	| { kind: 'host.invite-answer'; id: string; answer: HostAnswer; by: PersonRef }
	| { kind: 'host.asked'; by: PersonRef; control: AskTarget }
	| { kind: 'phase.prompt'; to: Phase; switchesAt: string }
	/** D-37 to a phone that (re)connected during its own turn's intro: the `turn.you-up` its socket missed (#4628). */
	| { kind: 'turn.you-up'; turnId: string }
	/** To one screen: reload the page (T-16, D-28), with who asked and when (D-47). */
	| ({ kind: 'tv.reload' } & TvReload);

/** One room-global `rev` (DL batch 3): a delta frame covers `from..rev`, and a client applies it when
 *  `from <= its rev + 1`. A frame addressed to one socket bumps nothing. */
export type ServerFrame =
	/** `build` (#4133): SvelteKit's build version of the client core serves now, on a TV's and a phone's snapshot. A
	 *  page on another build moves to this one at its next quiet moment. Absent with no build (tests, pre-build). */
	| { t: 'snapshot'; epoch: string; rev: number; room: PhoneRoom | TvSnapshot | AdminSnapshot; build?: string }
	| { t: 'delta'; epoch: string; from: number; rev: number; d: Delta[] }
	| { t: 'event'; e: RoomEvent }
	| { t: 'ack'; opId: OpId; rev: number; undo?: UndoToken }
	| { t: 'reject'; opId: OpId; code: ErrorCode; detail?: Record<string, string> }
	| { t: 'error'; code: ErrorCode }
	/** The answer to `hb`, so a client's liveness watchdog hears the socket (DL batch 3, ST-004). With the `hb`'s `t0`,
	 *  `at` is core's wall clock when it answered: the one `Now.positionAt` is on (#3586). */
	| { t: 'hb'; t0?: number; at?: number };

/** An epoch is a server-minted id; anything longer is not one. */
const EPOCH_MAX = 64;
/** A cmd's `opId` is a client-minted UUID and its `nightId` a server one; as `join.ts`'s, and the ops' ids (#4664). */
const ID_MAX = 64;

export type ParsedClientFrame =
	| { ok: true; frame: ClientFrame }
	/** `opId` is set when a `cmd` carried a usable one, so the caller can address its `reject`. */
	| { ok: false; code: 'bad_request'; opId?: OpId };

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Validates one decoded inbound frame. Unknown fields are dropped; a wrong type is `bad_request`. */
export function parseClientFrame(v: unknown): ParsedClientFrame {
	const bad = { ok: false, code: 'bad_request' } as const;
	if (!isObject(v)) return bad;
	switch (v.t) {
		case 'hello': {
			if (v.epoch !== undefined && !(typeof v.epoch === 'string' && v.epoch.length <= EPOCH_MAX)) return bad;
			if (v.rev !== undefined && !(Number.isInteger(v.rev) && (v.rev as number) >= 0)) return bad;
			if (v.start !== undefined && typeof v.start !== 'boolean') return bad;
			if (v.viewer !== undefined && !(typeof v.viewer === 'string' && v.viewer.length <= EPOCH_MAX)) return bad;
			const frame: Extract<ClientFrame, { t: 'hello' }> = { t: 'hello' };
			if (v.epoch !== undefined) frame.epoch = v.epoch as string;
			if (v.rev !== undefined) frame.rev = v.rev as number;
			if (v.start === true) frame.start = true;
			if (v.viewer !== undefined) frame.viewer = v.viewer as string;
			return { ok: true, frame };
		}
		case 'hb':
			if (v.t0 !== undefined && !(typeof v.t0 === 'number' && Number.isFinite(v.t0))) return bad;
			return { ok: true, frame: v.t0 === undefined ? { t: 'hb' } : { t: 'hb', t0: v.t0 } };
		case 'resync':
			return { ok: true, frame: { t: v.t } };
		case 'cmd': {
			// #4664: an opId is a client-minted UUID, kept for 10 min by the op ledger; a longer one isn't one, and isn't
			// echoed back.
			if (typeof v.opId !== 'string' || v.opId.length === 0 || v.opId.length > ID_MAX) return bad;
			const op = parseRoomOp(v.op);
			const night = v.nightId === undefined || (typeof v.nightId === 'string' && v.nightId.length <= ID_MAX);
			if (!op || !night) return { ...bad, opId: v.opId };
			return {
				ok: true,
				frame: { t: 'cmd', opId: v.opId, op, ...(v.nightId !== undefined && { nightId: v.nightId as string }) }
			};
		}
		default:
			return bad;
	}
}
