// In-memory authoritative state — the source of truth on the hot path. Reads never touch disk; a broadcast's deltas are computed from RAM (sub-ms). Writes update memory, bump `rev`, and schedule a write-behind flush to SQLite. Hydrated once on boot. See ARCHITECTURE §9.

import {
	applyAndReseq,
	assignSeqs,
	inLine,
	isTerminal,
	isWaiting,
	type Ordering,
	type QueueOp,
	type QueueEntry,
	type PlaybackState
} from '../../contract';
import { errorLine } from '../../error-report';

export interface StatePersistence {
	/** Write-behind sink. Called (debounced) after mutations; must be side-effect-only. */
	persist(snapshot: { entries: QueueEntry[]; playback: PlaybackState; positionAt?: number | null }): void;
}

const NOOP_PERSIST: StatePersistence = { persist() {} };

/** The playback fields whose change moves the playhead, or stops or starts it running (`positionAt`). */
const MOVES_PLAYHEAD: readonly (keyof PlaybackState)[] = ['positionSec', 'isPlaying', 'currentEntryId', 'introUntil'];

/** The resolution predicate: does `currentEntryId` name a live entry? The SINGLE production statement of it — both `hydrate`'s boot self-heal (below) and `reconcileOnReady`'s runtime recovery (player.ts) call this, so "what resolves" has one answer instead of two copies that could drift. Lives here because store owns both `entries` and `PlaybackState`; `realtime` already imports from `state`. */
export function entryResolves(entries: readonly QueueEntry[], currentEntryId: string | null): boolean {
	return entries.some((e) => e.id === currentEntryId);
}

export class AuthoritativeState {
	#entries: QueueEntry[] = [];
	// Both per-song overrides start null = "defer to the room default", NOT a concrete value. setPlayback filters only `undefined`, so an explicit null still writes through — clearing back to inheriting.
	#playback: PlaybackState = {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	#rev = 0;
	#stageTurns = 0;
	#persistence: StatePersistence;
	#flushTimer: ReturnType<typeof setTimeout> | null = null;
	#flushDelayMs: number;
	#flushFailures = 0;
	#orderingOf: () => Ordering;
	// Monotonic source of the server-owned `addedAt` stamp, re-stamped on every add at the hub seam (nextAddedAt) so the ordering input a room ranks singers by is never client-minted. Seeded on hydrate from the max persisted stamp so the monotonic guarantee holds across a reboot, not just within one process lifetime.
	#lastAddedAt = 0;
	// See `positionAt`.
	#positionAt: number | null = null;
	// See `headRev`.
	#headRev = 0;

	/** `orderingOf` is a GETTER, not a value: the room's ordering algorithm is a setting that can change mid-party, and the sing-history it may read changes every time a song starts. Reading it per mutation means nothing has to be re-wired when either moves. Defaults to `{}` — fair rotation — so a caller with no settings to hand (tests, a boot path) gets the pre-setting behaviour. */
	constructor(
		persistence: StatePersistence = NOOP_PERSIST,
		flushDelayMs = 250,
		orderingOf: () => Ordering = () => ({})
	) {
		this.#persistence = persistence;
		this.#flushDelayMs = flushDelayMs;
		this.#orderingOf = orderingOf;
	}

	/** D-37: the turn On deck in `entries`, the next to play after the stage. The app sets the real rule (`nextPlayable`,
	 *  which knows which songs are ready); without one, the first turn in the line. */
	onDeckOf: (entries: readonly QueueEntry[]) => string | null = (entries) =>
		[...entries].sort((a, b) => a.rotationSeq - b.rotationSeq).find(inLine)?.id ?? null;

	get rev(): number {
		return this.#rev;
	}
	/** How many times the stage changed hands (`currentEntryId`, idle included). A stage that reads idle again after a
	 *  turn came and went has a new count, where its id alone says nothing changed (#3886). */
	get stageTurns(): number {
		return this.#stageTurns;
	}
	/** Defensive copy — callers must not mutate authoritative arrays. */
	get entries(): QueueEntry[] {
		return this.#entries.map((e) => ({ ...e }));
	}
	get playback(): PlaybackState {
		return { ...this.#playback };
	}
	/** When `positionSec` was true, if a TV's report of the song playing on set it (`setPosition`'s `at`), on the clock
	 *  that report was timed by; null when a change of the playback set it since (a seek, a pause, a new song) or no report
	 *  came since boot, and then it is true now. A TV that redials mid-song is told the playhead it left, still running,
	 *  not that old position as of the redial, which pulled its audio back by the gap (#4191). Saved with the position, so a restart keeps it too (#4192). */
	get positionAt(): number | null {
		return this.#positionAt;
	}
	/** The rev of the playhead's last move (a seek, a pause or play, a new song or intro). The TV echoes the one it
	 *  played under on each report (`Now.headRev`), so a report it sent before a move reached it is told from one sent
	 *  after (#4207). Memory only, like `rev`: a restart starts both again, and a TV's older echo then reads as current. */
	get headRev(): number {
		return this.#headRev;
	}

	/** Seed from durable storage on boot (does NOT bump rev or schedule a flush). */
	hydrate(entries: QueueEntry[], playback: (PlaybackState & { positionAt?: number | null }) | null): void {
		this.#entries = assignSeqs(
			entries.filter((e) => !isTerminal(e)),
			this.#orderingOf()
		);
		// Seed the monotonic addedAt counter above every stamp just loaded (terminal rows filtered above still count — a later add must not collide with a done entry's stamp either).
		for (const e of entries) {
			if (Number.isFinite(e.addedAt) && e.addedAt > this.#lastAddedAt) this.#lastAddedAt = e.addedAt;
		}
		if (playback) {
			const { positionAt = null, ...saved } = playback;
			this.#playback = { ...saved };
			// A song saved playing runs on from its last report through the restart (#4192); any other is true at boot.
			this.#positionAt = saved.isPlaying ? positionAt : null;
			// Self-heal a persisted DANGLING currentEntryId: persist() snapshots entries and playback independently, so a room saved while the playing entry was already pruned stores an id naming no live entry, which would otherwise survive the reboot and jam the `!currentEntryId` auto-start gates. Drop it here to unjam them — there is no boot reconcile (boot only resumes a saved intro or hold, `resumeWait` in ws/room.ts's `bind`). The room is left genuinely idle with a ready queue; recovery happens on the next real event that runs reconcileOnReady: a line op or its Undo (ws/room.ts), onMediaReady (app.ts), a party start or End-the-night Undo (night-end.ts), or a manual play.
			if (this.#playback.currentEntryId !== null && !entryResolves(this.#entries, this.#playback.currentEntryId)) {
				this.#playback = {
					...this.#playback,
					currentEntryId: null,
					isPlaying: false,
					introUntil: null,
					heldUntilMs: null,
					pausedBy: null
				};
				this.#positionAt = null;
			}
		}
	}

	/** Re-derive the ordering WITHOUT a queue op — for when the ordering itself changed rather than the queue (the room switched algorithm, or a singer's sing-history moved). Returns null when the resulting order is IDENTICAL and touches nothing (no rev bump, no flush) — what makes it safe to call unconditionally from the playback path and the settings endpoint, since republishing an unchanged snapshot would make every client re-adopt state and re-apply pending ops for nothing. */
	reorder(): { rev: number; entries: QueueEntry[] } | null {
		const next = assignSeqs(this.#entries, this.#orderingOf());
		const same = next.length === this.#entries.length && next.every((e, i) => e.id === this.#entries[i]!.id);
		if (same) return null;
		this.#entries = next;
		this.#rev++;
		this.#scheduleFlush();
		return { rev: this.#rev, entries: this.entries };
	}

	/** Apply a queue op authoritatively via the SHARED `applyAndReseq` (the same function the client optimistic store runs), which handles move-as-addedAt-permute, prunes terminal entries, and re-derives the room's ordering as contiguous rotationSeq. Bumps rev, schedules write-behind, and returns the canonical op + the authoritative (pruned, reseq'd) entries snapshot for the broadcast. */
	applyQueueOp(
		op: QueueOp,
		extra: Partial<Ordering> = {}
	): { rev: number; canonicalOps: QueueOp[]; entries: QueueEntry[] } {
		// `extra` is what only the caller knows: the held On deck entry an add must land behind (hub.ts).
		const deckWas = this.onDeckOf(this.#entries);
		this.#entries = applyAndReseq(this.#entries, op, { ...this.#orderingOf(), ...extra });
		// D-37: a turn that leaves On deck, whatever moved it (a Play next, an add or a step-in landing ahead), is not
		// "ready" any more: it said so for that moment only. The op's own target is cleared in `applyAndReseq`.
		if (deckWas && deckWas !== this.onDeckOf(this.#entries))
			this.#entries = this.#entries.map((e) => (e.id === deckWas && e.ready ? { ...e, ready: false } : e));
		this.#rev++;
		this.#scheduleFlush();
		return { rev: this.#rev, canonicalOps: [op], entries: this.entries };
	}

	/** Give every QUEUED turn of `from` singers to `to`, in place: slots, prefs and holds stay. Returns how many moved. */
	handOverQueued(from: ReadonlySet<string>, to: string): number {
		let moved = 0;
		this.#entries = this.#entries.map((e) => {
			if (!isWaiting(e) || !from.has(e.singerId)) return e;
			moved++;
			return { ...e, singerId: to };
		});
		if (moved) {
			this.#rev++;
			this.#scheduleFlush();
		}
		return moved;
	}

	/** #5331: Undo of a Wait a turn takes back its record too, so the turn reads as it did before it. */
	clearDeferred(id: string): void {
		if (!this.#entries.some((e) => e.id === id && e.deferred)) return;
		this.#entries = this.#entries.map((e) => (e.id === id ? { ...e, deferred: undefined } : e));
		this.#rev++;
		this.#scheduleFlush();
	}

	/** Mint the next server-owned `addedAt` for an add op. MONOTONIC: `Math.max(Date.now(), last + 1)` so two adds in the same millisecond still get distinct, strictly increasing stamps — the ordering ranks singers by this value, and the client store's move-as-addedAt-permute needs it total. Per-room state (not a module global), seeded from persisted state on hydrate. */
	nextAddedAt(): number {
		this.#lastAddedAt = Math.max(Date.now(), this.#lastAddedAt + 1);
		return this.#lastAddedAt;
	}

	/** The night's close ends the stage too, idle or not, so no Undo minted before it outlives it (#4602). */
	closeStage(): void {
		this.#stageTurns++;
	}

	setPlayback(patch: Partial<PlaybackState>): { rev: number; playback: PlaybackState } {
		// Drop undefined keys instead of spreading them in — a patch carrying `positionSec: undefined` would overwrite a good value with undefined, which the write-behind flush then persists as NULL against a NOT NULL column, throwing a SQLiteError out of the flush timer and KILLING THE PROCESS asynchronously. A NON-FINITE number (NaN/Infinity, e.g. from an unvalidated wire seek) is the same crash by a different door — SQLite stores NaN as NULL too — so drop those here too, as the last-line guard behind player.ts.
		const defined = Object.fromEntries(
			Object.entries(patch).filter(([, v]) => v !== undefined && !(typeof v === 'number' && !Number.isFinite(v)))
		) as Partial<PlaybackState>;
		if ('currentEntryId' in defined && defined.currentEntryId !== this.#playback.currentEntryId) this.#stageTurns++;
		// The playhead moved, or stopped or started running: what it reads is true now, not at the TV's last report.
		const moved = MOVES_PLAYHEAD.some((k) => k in defined);
		if (moved) this.#positionAt = null;
		this.#playback = { ...this.#playback, ...defined };
		this.#rev++;
		if (moved) this.#headRev = this.#rev;
		this.#scheduleFlush();
		return { rev: this.#rev, playback: this.playback };
	}

	/** Update ONLY the playback position WITHOUT bumping rev: TV `ontimeupdate` fires ~4×/sec, and routing it through setPlayback would advance rev with no broadcast, freezing every client's localRev and forcing a full resync on the next real patch. Position is ephemeral telemetry, not authoritative queue state — it never gates reconciliation. */
	setPosition(positionSec: number, at?: number): void {
		// A non-finite position is IGNORED, not floored: `Math.floor(undefined)` is NaN, and SQLite stores NaN as NULL, which would violate `NOT NULL playback_state.position_sec` from inside the flush timer. Dropping a bad telemetry sample costs nothing; crashing the room costs the party.
		if (!Number.isFinite(positionSec)) return;
		this.#positionAt = at ?? null;
		// Keep SUB-SECOND precision in the broadcast/in-memory position — flooring here made the first ~1.25s of every song (and every restart) broadcast an exact `positionSec: 0`, which guide-sync.ts's `restartToZero` clause reads as an unambiguous rewind, so any command in that window re-seeked the master and guide back to 0. The floor for the `integer` DB column moves to the persistence boundary instead; the negative clamp stays here (a negative playhead is nonsense).
		this.#playback = { ...this.#playback, positionSec: Math.max(0, positionSec) };
		this.#scheduleFlush(); // still persisted (write-behind) so a resumed session is roughly correct
	}

	#scheduleFlush(delayMs = this.#flushDelayMs): void {
		if (this.#flushTimer) return; // coalesce bursts into one write
		this.#flushTimer = setTimeout(() => {
			this.#flushTimer = null;
			try {
				this.#persistence.persist({ entries: this.entries, playback: this.playback, positionAt: this.#positionAt });
				this.#flushFailures = 0;
			} catch (err) {
				// A throw out of this timer is an uncaught exception that kills the party (SQLITE_FULL on a disk
				// filling with stems, SQLITE_BUSY past busy_timeout). Memory stays authoritative, so log loudly and
				// retry with backoff; the retry writes the latest snapshot.
				this.#retryFlush(err);
			}
		}, delayMs);
	}

	#retryFlush(err: unknown): void {
		this.#flushFailures++;
		const retryMs = Math.min(Math.max(this.#flushDelayMs, 1) * 2 ** this.#flushFailures, 30_000);
		console.error(
			`[state] write-behind flush failed (${this.#flushFailures}x), retrying in ${retryMs}ms: ${errorLine(err)}`
		);
		this.#scheduleFlush(retryMs);
	}

	/** `flushNow` when a write is waiting, else nothing: what must reach disk after the line does (the op ledger,
	 *  #5278) calls this first. Throws as `flushNow` does. */
	flushPending(): void {
		if (this.#flushTimer) this.flushNow();
	}

	/** Force a synchronous flush (e.g. on graceful shutdown / in tests). A failed write is retried as the timer's is
	 *  (#4088), and still thrown, so the caller knows it is not on disk yet. */
	flushNow(): void {
		if (this.#flushTimer) {
			clearTimeout(this.#flushTimer);
			this.#flushTimer = null;
		}
		try {
			this.#persistence.persist({ entries: this.entries, playback: this.playback, positionAt: this.#positionAt });
		} catch (err) {
			this.#retryFlush(err);
			throw err;
		}
		this.#flushFailures = 0;
	}
}
