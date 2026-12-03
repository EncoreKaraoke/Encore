// The one socket protocol: hello, snapshot, deltas, commands and acks (03 §1.2, D-01), and the inbound guard
// every client frame passes (API-02). Not wired yet: today's frames stay until their D-items replace them.

import type { ErrorCode } from './errors';
import type { NoticeWireKey } from './notices';
import { parseRoomOp, type RoomOp, type UndoToken } from './ops';
import type { HostAnswer, AskTarget, PersonRef } from './roles';
import type { AdminSnapshot, Delta, Phase, RoomSnapshot, TvSnapshot } from './state';

export type OpId = string;

export type ClientFrame =
	{ t: 'hello'; epoch?: string; rev?: number } | { t: 'hb' } | { t: 'resync' } | { t: 'cmd'; opId: OpId; op: RoomOp };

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
	| { kind: 'host.invite-cancelled'; id: string }
	| { kind: 'host.invite-answer'; id: string; answer: HostAnswer; by: PersonRef }
	| { kind: 'host.asked'; by: PersonRef; control: AskTarget }
	| { kind: 'phase.prompt'; to: Phase; switchesAt: string };

/** @knipignore Contract surface; the server's sender and the client's reader arrive with D-01's wiring. */
export type ServerFrame =
	| { t: 'snapshot'; epoch: string; rev: number; room: RoomSnapshot | TvSnapshot | AdminSnapshot }
	| { t: 'delta'; epoch: string; rev: number; d: Delta[] }
	| { t: 'event'; e: RoomEvent }
	| { t: 'ack'; opId: OpId; rev: number; undo?: UndoToken }
	| { t: 'reject'; opId: OpId; code: ErrorCode; detail?: Record<string, string> };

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
			if (v.epoch !== undefined && typeof v.epoch !== 'string') return bad;
			if (v.rev !== undefined && !(Number.isInteger(v.rev) && (v.rev as number) >= 0)) return bad;
			const frame: Extract<ClientFrame, { t: 'hello' }> = { t: 'hello' };
			if (v.epoch !== undefined) frame.epoch = v.epoch as string;
			if (v.rev !== undefined) frame.rev = v.rev as number;
			return { ok: true, frame };
		}
		case 'hb':
		case 'resync':
			return { ok: true, frame: { t: v.t } };
		case 'cmd': {
			if (typeof v.opId !== 'string' || v.opId.length === 0) return bad;
			const op = parseRoomOp(v.op);
			return op ? { ok: true, frame: { t: 'cmd', opId: v.opId, op } } : { ...bad, opId: v.opId };
		}
		default:
			return bad;
	}
}
