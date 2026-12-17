// Who is in the room RIGHT NOW. The singer table is append-only, so "everyone who ever joined" grows
// unbounded and the roster must show who is here.
//
// REF-COUNTED, because a singer legitimately holds several sockets at once and dropping on the FIRST close
// would flicker them out while still present. A dropped socket alone is ambiguous, so departure goes through
// a GRACE CLOCK — see contract/queue/membership.ts for why the clock starts on an empty queue, not the drop.

import { memberState, shouldStartClock, shouldClearClock, type MemberFacts, type MemberState } from '../../contract';

/** D-20: a phone with no socket stays `here` this long before it reads `away`, so a tunnel or a reload is no blip.
 *  `ENCORE_AWAY_AFTER_MS` shortens it for a probe that watches the change. */
export const AWAY_AFTER_MS =
	Number(process.env.ENCORE_AWAY_AFTER_MS) > 0 ? Number(process.env.ENCORE_AWAY_AFTER_MS) : 60_000;

/** D-20: an open socket that sends nothing this long reads away too (a locked phone's socket can stay open). Not
 *  shortened by `ENCORE_AWAY_AFTER_MS`: phones beat every 15 s, so a shorter quiet limit would flap. */
export const QUIET_AFTER_MS = 60_000;

/** One singer's socket count plus the timestamps `memberState` derives membership from. */
interface SingerPresence {
	sockets: number;
	awaySince?: number;
	/** The last frame any of their sockets sent. */
	lastBeat?: number;
	clockStartedAt?: number;
	/** The session was ended on the server: nobody can come back as them, so the name is held only by a turn. */
	ended?: boolean;
}

export interface MembershipSnapshot {
	/** Live socket. Insertion (arrival) order. */
	here: string[];
	/** In the room but unreachable. */
	away: string[];
	/** Newly expired, so a caller can release their names. */
	gone: string[];
}

export class PresenceTracker {
	#rec = new Map<string, SingerPresence>();

	#get(singerId: string): SingerPresence {
		let r = this.#rec.get(singerId);
		if (!r) {
			r = { sockets: 0 };
			this.#rec.set(singerId, r);
		}
		return r;
	}

	/** @returns true when this made them newly here, i.e. worth broadcasting. */
	connect(singerId: string, now?: number): boolean {
		const r = this.#get(singerId);
		const was = r.sockets;
		// A new tab beside a quiet one brings them back too.
		const wasQuiet = now !== undefined && this.#quiet(r, now, QUIET_AFTER_MS);
		r.sockets = was + 1;
		// CANCELS the clock rather than pausing it: a stale start would expire them early on the next drop.
		r.awaySince = undefined;
		r.clockStartedAt = undefined;
		if (now !== undefined) r.lastBeat = now;
		return was === 0 || wasQuiet;
	}

	/** Any frame from one of their sockets. @returns true when it ends a quiet spell, i.e. worth re-evaluating. */
	beat(singerId: string, now: number, quietAfterMs = QUIET_AFTER_MS): boolean {
		const r = this.#rec.get(singerId);
		if (r?.lastBeat === undefined) return false;
		const wasQuiet = this.#quiet(r, now, quietAfterMs);
		r.lastBeat = now;
		if (wasQuiet) r.clockStartedAt = undefined;
		return wasQuiet;
	}

	/** `lastBeat` is only set while a socket is open, so a closed phone is never "quiet", just away. */
	#quiet(r: SingerPresence, now: number, quietAfterMs: number): boolean {
		return r.lastBeat !== undefined && now - r.lastBeat >= quietAfterMs;
	}

	/** @returns true when this took them from here to away. */
	disconnect(singerId: string, now: number, quietAfterMs = QUIET_AFTER_MS): boolean {
		const r = this.#rec.get(singerId);
		if (!r || r.sockets === 0) return false; // unknown singer, or already away — no-op, not a zero entry
		r.sockets -= 1;
		if (r.sockets > 0) return false;
		// A quiet socket already read away since its last beat (#3823): its close keeps that, not a fresh minute of here.
		r.awaySince = this.#quiet(r, now, quietAfterMs) ? r.lastBeat : now;
		r.lastBeat = undefined;
		// NOT started here: it starts on the first sweep finding them with no pending songs.
		return true;
	}

	/** Everyone it has a record of since boot: here, away or quiet, until a Leave forgets them. */
	known(): string[] {
		return [...this.#rec.keys()];
	}

	/** In arrival order. */
	online(): string[] {
		return [...this.#rec.entries()].filter(([, r]) => r.sockets > 0).map(([id]) => id);
	}

	/** When their last socket closed, while they have none; or, with `now`, their last beat while they are quiet. */
	awaySinceOf(singerId: string, now?: number, quietAfterMs = QUIET_AFTER_MS): number | undefined {
		const r = this.#rec.get(singerId);
		if (!r) return undefined;
		if (r.sockets === 0) return r.awaySince;
		return now !== undefined && this.#quiet(r, now, quietAfterMs) ? r.lastBeat : undefined;
	}

	/** Exposed for the ref-count assertions in tests. */
	sockets(singerId: string): number {
		return this.#rec.get(singerId)?.sockets ?? 0;
	}

	/** One singer's membership, without advancing any clock. */
	stateOf(singerId: string, now: number, graceMs: number, hasPendingSongs: boolean): MemberState {
		const r = this.#rec.get(singerId);
		if (!r || (r.ended && !hasPendingSongs)) return 'gone';
		return memberState({ ...r, hasPendingSongs }, now, graceMs);
	}

	/** A session ended on the server (Reset phones, Sign out other phones, Delete me): its sockets no longer count,
	 *  and its name is held while it has a queued or playing turn, then freed with no grace window. */
	endSession(singerId: string, now: number): void {
		const r = this.#rec.get(singerId);
		if (!r) return;
		r.sockets = 0;
		r.awaySince ??= now;
		r.lastBeat = undefined;
		r.ended = true;
	}

	/** What an EXPLICIT leave uses: telling us removes the ambiguity the grace window exists for, so the
	 *  name returns to the pool immediately. */
	forget(singerId: string): boolean {
		return this.#rec.delete(singerId);
	}

	/** At the night's close: everyone with no open socket is forgotten, so a past guest's id leaves `known()`.
	 *  `onRollback` puts them back when the command running the close throws (#5774). */
	forgetOffline(onRollback: (undo: () => void) => void = () => {}): string[] {
		const gone = [...this.#rec].filter(([, r]) => r.sockets === 0);
		for (const [id] of gone) this.#rec.delete(id);
		onRollback(() => {
			for (const [id, r] of gone) if (!this.#rec.has(id)) this.#rec.set(id, r);
		});
		return gone.map(([id]) => id);
	}

	/** The ONLY thing that starts or clears a grace clock, or moves a singer to `gone`, which is a property
	 *  of elapsed time rather than a socket event. A gone singer is FORGOTTEN, not kept as a tombstone. */
	evaluate(opts: {
		now: number;
		graceMs: number;
		hasPendingSongs: (singerId: string) => boolean;
		awayAfterMs?: number;
		quietAfterMs?: number;
	}): MembershipSnapshot {
		const { now, graceMs, hasPendingSongs, awayAfterMs = AWAY_AFTER_MS, quietAfterMs = QUIET_AFTER_MS } = opts;
		const here: string[] = [];
		const away: string[] = [];
		const gone: string[] = [];

		for (const [id, r] of [...this.#rec]) {
			// A quiet socket counts as none, away since its last beat; the grace clock runs from there as after a close.
			const quiet = this.#quiet(r, now, quietAfterMs);
			const facts: MemberFacts = {
				...r,
				...(quiet && { sockets: 0, awaySince: r.lastBeat }),
				hasPendingSongs: hasPendingSongs(id)
			};
			if (r.ended && !facts.hasPendingSongs) {
				gone.push(id);
				this.#rec.delete(id);
				continue;
			}
			if (shouldClearClock(facts)) {
				r.clockStartedAt = undefined;
				facts.clockStartedAt = undefined;
			} else if (shouldStartClock(facts)) {
				r.clockStartedAt = now;
				facts.clockStartedAt = now;
			}
			switch (memberState(facts, now, graceMs)) {
				case 'here':
					here.push(id);
					break;
				case 'away':
					// Not away yet: the phone dropped under a minute ago.
					if (r.awaySince !== undefined && !r.ended && now - r.awaySince < awayAfterMs) here.push(id);
					else away.push(id);
					break;
				case 'gone':
					// An open socket keeps the record, so its next beat can bring them back; the close that follows
					// finds the clock already run out and lets them go on the next sweep.
					if (quiet) {
						away.push(id);
						break;
					}
					gone.push(id);
					this.#rec.delete(id);
					break;
			}
		}
		return { here, away, gone };
	}
}
