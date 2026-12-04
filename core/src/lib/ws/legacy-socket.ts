// shortcut: old-UI shim for D-01, deleted with legacy-adapter.ts by the switch PRs; phase 9 deletes the file. The D-01
// envelope in, today's events out: the old stores read a snapshot's or delta's `legacy` field (DL-BLD-38), and this is
// the only reader of it. It holds the socket's epoch and rev to spot a gap. See docs/SERVER.md#the-socket-protocol.
// Apart from legacy-adapter.ts because /tv's socket needs only this, and that file's phone shims carry the phone copy.
import type { ServerEvent } from '$lib/contract';
import type { ClientFrame, ServerFrame } from '$lib/contract/socket';
import type { LegacyFrame } from './legacy-frame';

export interface Unwrapped {
	events: ServerEvent[];
	/** A frame to send back: `resync` when a delta skipped past us. */
	reply?: ClientFrame;
}

export class LegacyAdapter {
	#epoch: string | undefined;
	#rev = 0;
	/** A gap was seen and a snapshot asked for: deltas wait for it. */
	#waiting = false;
	/** Hello sent, its `hb` answer not yet heard. A delta that reaches a new socket before the hello is handled (its
	 *  own presence edge) is covered by the hello's replay or snapshot, so a gap then is no reason to resync. */
	#greeting = false;
	/** A sent `cmd`'s reject as the old event its sender reads (`legacyPlaybackRefusal`), until its answer comes. */
	#rejects = new Map<string, (code: string) => ServerEvent | null>();

	/** Read `opId`'s reject, when it comes, as `asEvent` says. */
	onReject(opId: string, asEvent: (code: string) => ServerEvent | null): void {
		this.#rejects.set(opId, asEvent);
	}

	/** The connection's first frame. No epoch even on a reconnect, so the answer is a snapshot: the old stores rebuild
	 *  on a reconnect's `queue:sync` (it resends their offline ops and is a fresh baseline). Replay is PartyClient's
	 *  (ENC-ST-004). */
	hello(): ClientFrame {
		this.#waiting = false;
		this.#greeting = true;
		// A new connection answers nothing sent on the old one.
		this.#rejects.clear();
		return { t: 'hello' };
	}

	read(frame: unknown): Unwrapped {
		if (frame === null || typeof frame !== 'object') return { events: [] };
		if (!('t' in frame)) return { events: [frame as ServerEvent] };
		const f = frame as ServerFrame | LegacyFrame;
		if (f.t === 'snapshot') {
			this.#epoch = f.epoch;
			this.#rev = f.rev;
			this.#waiting = false;
			return { events: 'legacy' in f ? (f.legacy ?? []) : [] };
		}
		if (f.t === 'hb') this.#greeting = false;
		if (f.t === 'ack' || f.t === 'reject') {
			const asEvent = this.#rejects.get(f.opId);
			this.#rejects.delete(f.opId);
			const e = f.t === 'reject' && asEvent ? asEvent(f.code) : null;
			return { events: e ? [e] : [] };
		}
		if (f.t !== 'delta') return { events: [] };
		// Before the first snapshot there is nothing to apply a delta to; the snapshot covers it.
		if (this.#epoch === undefined || this.#waiting) return { events: [] };
		if (f.epoch !== this.#epoch) return this.#gap();
		if (f.rev <= this.#rev) return { events: [] };
		if (f.from > this.#rev + 1) return this.#gap();
		this.#rev = f.rev;
		return { events: 'legacy' in f ? (f.legacy ?? []) : [] };
	}

	#gap(): Unwrapped {
		if (this.#greeting) return { events: [] };
		this.#waiting = true;
		return { events: [], reply: { t: 'resync' } };
	}
}
