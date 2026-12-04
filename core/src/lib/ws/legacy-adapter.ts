// shortcut: old-UI shim for D-01, deleted by the switch PRs (ENC-YOU-090/ENC-ROOM-090 phone, ENC-TVC-090 TV); phase 9
// deletes the file. The D-01 envelope in, today's events out: the old stores read a snapshot's or delta's `legacy`
// field (DL-BLD-38), and this is the only reader of it. It holds the socket's epoch and rev to spot a gap.
// See docs/SERVER.md#the-socket-protocol.

// Relative, not `$lib`: the server loads this file at runtime for the slot shim below.
import {
	PALETTE_STOPS,
	nearestPaletteStop,
	paletteStopAt,
	type ReactionKind,
	type ServerEvent,
	type Slot
} from '../contract';
import { singerSlots as SINGER_SLOTS } from '../design/tokens';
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

	/** The connection's first frame. No epoch even on a reconnect, so the answer is a snapshot: the old stores rebuild
	 *  on a reconnect's `queue:sync` (it resends their offline ops and is a fresh baseline). Replay is PartyClient's
	 *  (ENC-ST-004). */
	hello(): ClientFrame {
		this.#waiting = false;
		this.#greeting = true;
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

// shim: legacy-adapter. Singers have a slot 1-10 now (D-27); the old screens draw a hex from the 48-hue wheel.
// Slot N reads as the wheel stop at N/10 of the way round, and a hex the old ring picked maps back to the nearest
// slot, so slot -> colour -> slot round-trips. Deleted with the wheel by the switch PRs.
const SLOT_STEP = PALETTE_STOPS.length / SINGER_SLOTS;

export function legacySlotColor(slot: Slot): string {
	return paletteStopAt((slot - 1) * SLOT_STEP).fill;
}

export function slotOfLegacyColor(hex: string): Slot {
	const index = PALETTE_STOPS.indexOf(nearestPaletteStop(hex));
	return ((Math.round(index / SLOT_STEP) % SINGER_SLOTS) + 1) as Slot;
}

// shim: legacy-adapter — the old phone's cheer as D-06's `react` cmd (its `room:react` frame is gone). The Room
// switch PR sends it from PartyClient instead.
export function legacyReact(turnId: string, kind: ReactionKind): ClientFrame {
	return { t: 'cmd', opId: crypto.randomUUID(), op: { op: 'react', turnId, kind } };
}
