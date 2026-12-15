// Night phases (03 D-22, OPEN-P1): the phase on now, auto or manual, the prompt to the host, Not yet, and never a
// switch mid-song. Pure: the clock, the stage and the store come in as deps. See docs/SERVER.md#night-phases.
// Relative imports only: server.ts reaches this.

import type { PersonRef } from '../../contract/roles';
import type { Phase, PhasePending, PhaseState } from '../../contract/state';
import type { StoredPhase } from '../rooms/repository';

/** With no answer, a prompt switches after this. */
export const PROMPT_MS = 60_000;
/** "Not yet" holds the prompt this long (D-22: 20 min). */
export const HOLD_MS = 20 * 60_000;
/** The room's default phase times (R27, OD-05), minutes after local midnight; past midnight runs over 1440. */
export const PEAK_AT = 1320;
export const LATE_AT = 1470;
/** Before this, local time counts as the night before (02:00 is 1560, not 120). */
const DAY_TURNS_AT = 6 * 60;
const ORDER: Phase[] = ['warmup', 'peak', 'late'];

export interface PhaseDeps {
	now: () => number;
	/** Minutes after local midnight at `ms`. */
	localMinutes: (ms: number) => number;
	/** A song on stage (paused counts) and when it ends, ms; a switch waits for it. */
	stage: () => { on: boolean; endsAt: number };
	/** Who a prompt goes to first: the room's host. */
	host: () => PersonRef | null;
	load: () => StoredPhase;
	save: (patch: Partial<StoredPhase>) => void;
	/** Times from the room's settings (D-43). */
	times?: () => { peakAt: number; lateAt: number };
	/** Has the party started (D-39)? Before it, and after the night's close, the clock moves nothing (#4944). */
	started?: () => boolean;
	/** Hands over how to put this memory back if the running command throws (`state.onRollback`, #5725). */
	rollback?: (undo: () => void) => void;
}

export interface PhaseView extends StoredPhase {
	pending: PhasePending | null;
	heldUntil: number | null;
}

/** What one step did: the room changed (broadcast it), and who to prompt, if anyone. */
export interface PhaseStep {
	changed: boolean;
	prompt?: PhasePending;
	switched?: Phase;
}

/** The phase the clock says, forward only: a night never runs back to warm-up (shortcut: clock only; D-22's energy
 *  signal, singers in the last 30 min and cheers per minute, can only move it sooner, add it with the recap work). */
export function clockPhase(minutes: number, peakAt = PEAK_AT, lateAt = LATE_AT): Phase {
	const m = minutes < DAY_TURNS_AT ? minutes + 1440 : minutes;
	return m >= lateAt ? 'late' : m >= peakAt ? 'peak' : 'warmup';
}

/** The zone the phase clock reads (#2346): an explicit `TZ` wins (the core's own local time, undefined here);
 *  without one, the zone the latest phone reported; else the core's own, which is UTC in a container. */
export function phaseZone(envTz: string | undefined, phoneZone: string | null | undefined): string | undefined {
	return envTz ? undefined : (phoneZone ?? undefined);
}

/** The room's phone zone: the host's phone when the room has a host that reported one, else the latest phone's. */
export function roomPhoneZone(
	zones: ReadonlyMap<string, string> | undefined,
	hostSingerId: string | undefined,
	latest: string | null | undefined
): string | null {
	return (hostSingerId && zones?.get(hostSingerId)) || latest || null;
}

/** Minutes after midnight at `ms` in `zone`, or in the core's local time when no zone is given. */
export function minutesIn(ms: number, zone?: string): number {
	if (!zone) {
		const d = new Date(ms);
		return d.getHours() * 60 + d.getMinutes();
	}
	const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' });
	const get = (type: string) => Number(f.formatToParts(ms).find((p) => p.type === type)?.value ?? 0);
	return get('hour') * 60 + get('minute');
}

export function createPhases(deps: PhaseDeps) {
	let pending: PhasePending | null = null;
	// A pick held for the song's end is stored, so a restart mid-song still lands it (#5360); the clock's prompt is not.
	// Read at first use: the store isn't up while the app is being built.
	let restored = false;
	const restore = (): void => {
		if (restored) return;
		restored = true;
		pending ??= deps.load().held ?? null;
	};
	// The pending prompt is auto's own suggestion, not a pick held for the song's end.
	let pendingAuto = false;
	let heldUntil: number | null = null;
	// Whoever last turned auto on: the prompt's second choice after the host.
	let autoBy: PersonRef | null = null;
	// A switch due with nobody to ask (or an answer of `switch`), waiting for the song to end.
	let due: Phase | null = null;
	const iso = (ms: number) => new Date(ms).toISOString();
	/** #5725: a step's memory goes back with its command's rollback, as its stored half (`held`, the phase) does. A
	 *  hand-off that threw otherwise lost the switch held for the song's end until a restart. */
	function keep(): void {
		if (!deps.rollback) return;
		const was = { pending, restored, pendingAuto, heldUntil, autoBy, due };
		deps.rollback(() => void ({ pending, restored, pendingAuto, heldUntil, autoBy, due } = was));
	}

	function forget(): void {
		if (pending && !pendingAuto) deps.save({ held: null });
		pending = null;
	}

	function apply(to: Phase): PhaseStep {
		forget();
		due = null;
		if (deps.load().phase === to) return { changed: true };
		deps.save({ phase: to, since: deps.now() });
		return { changed: true, switched: to };
	}

	const phases = {
		view(): PhaseView {
			restore();
			return { ...deps.load(), pending, heldUntil: heldUntil !== null && heldUntil > deps.now() ? heldUntil : null };
		},

		/** The night's close (#4876): the next night starts at warm-up, on auto, Last call off, nothing pending or held. */
		reset(): void {
			keep();
			pending = null;
			pendingAuto = false;
			heldUntil = null;
			due = null;
			autoBy = null;
			deps.save({ phase: 'warmup', mode: 'auto', lastCall: false, since: deps.now(), held: null });
		},

		/** A pick by hand (C-07): auto turns off now; the phase changes now, or when the song on stage ends. */
		pick(to: Phase, by: PersonRef): PhaseStep {
			keep();
			restore();
			deps.save({ mode: 'manual' });
			const stage = deps.stage();
			if (!stage.on) return apply(to);
			due = null;
			pendingAuto = false;
			pending = { to, askedAt: iso(deps.now()), switchesAt: iso(Math.max(stage.endsAt, deps.now())), askedOf: by };
			deps.save({ held: pending });
			return { changed: true };
		},

		/** `hold`: H-08's Undo of an automatic switch, which the clock would otherwise ask again at once (#4929). */
		setMode(mode: 'auto' | 'manual', by: PersonRef, hold = false): PhaseStep {
			keep();
			if (mode === 'auto') autoBy = by;
			if (hold) heldUntil = deps.now() + HOLD_MS;
			const was = deps.load().mode;
			if (was === mode) return { changed: hold };
			deps.save({ mode });
			// Turning auto off drops a prompt it made, whoever turns it off (#4856); a held pick stays.
			if (mode === 'manual' && pendingAuto) pending = null;
			return { changed: true };
		},

		/** H-08's Undo of an automatic switch as one step (#5455): the phase it left, then Auto again, held. */
		putBack(to: Phase, by: PersonRef): PhaseStep {
			const picked = phases.pick(to, by);
			phases.setMode('auto', by, true);
			return { ...picked, changed: true };
		},

		setLastCall(on: boolean): PhaseStep {
			if (deps.load().lastCall === on) return { changed: false };
			deps.save({ lastCall: on });
			return { changed: true };
		},

		/** H-08's answer. `not-yet` holds the prompt 20 min; `switch` switches as soon as no song is on. */
		answer(answer: 'switch' | 'not-yet'): PhaseStep {
			keep();
			restore();
			if (!pending) return { changed: false };
			if (answer === 'not-yet') {
				forget();
				heldUntil = deps.now() + HOLD_MS;
				return { changed: true };
			}
			const to = pending.to;
			if (!deps.stage().on) return apply(to);
			forget();
			due = to;
			return { changed: true };
		},

		/** End now (#5087): the clock's own prompt goes, as nothing from the night asks after it; a pick held for the song
		 *  stays. An Undo of the end lets the clock ask again on its next turn. */
		drop(): PhaseStep {
			keep();
			if (!pending || !pendingAuto) return { changed: false };
			pending = null;
			pendingAuto = false;
			return { changed: true };
		},

		/** The song on stage just ended (#5264): a switch held for it applies now, before the next turn starts, so the TV
		 *  shows it between the two (T-09). The clock's own prompt keeps its minute, and switches here once that has run. */
		songEnded(): PhaseStep {
			keep();
			restore();
			if (deps.started && !deps.started()) return { changed: false };
			if (due) return apply(due);
			if (!pending) return { changed: false };
			const ran = deps.now() >= Date.parse(pending.switchesAt) && deps.load().mode === 'auto';
			return !pendingAuto || ran ? apply(pending.to) : { changed: false };
		},

		/** Who picked the switch held for the song's end, if a person did (its `notice.phase` names them). */
		heldBy(): PersonRef | null {
			restore();
			return (pending && !pendingAuto && pending.askedOf) || null;
		},

		/** Who may answer the pending prompt besides `canRoom('phases')`: the person it was asked of. */
		askedOf(): PersonRef | null {
			restore();
			return pending?.askedOf ?? null;
		},

		/** The clock's turn: a due switch once no song is on, a suggestion when auto, nothing mid-song. */
		tick(): PhaseStep {
			// A closed night stays in warm-up until the next Start the party: at 01:00 the clock would read late (#4944).
			keep();
			restore();
			if (deps.started && !deps.started()) return { changed: false };
			const now = deps.now();
			const stage = deps.stage();
			if (heldUntil !== null && heldUntil <= now) heldUntil = null;
			if (due && !stage.on) return apply(due);
			// The clock's prompt is the host's: a new host mid-minute is asked it, to the same time, and the old one no
			// longer is (#5086). A pick held for the song stays its picker's. shortcut: asked on the clock's next turn (10 s), not
			// at the hand-over itself; call `tick` from the host change if that lag shows.
			const host = deps.host();
			if (pending && pendingAuto && host && host.singerId !== pending.askedOf.singerId) {
				pending = { ...pending, askedOf: host };
				return { changed: true, prompt: pending };
			}
			const stored = deps.load();
			// An auto prompt switches only while auto is still on (#4856).
			const live = !pendingAuto || stored.mode === 'auto';
			if (pending && live && now >= Date.parse(pending.switchesAt) && !stage.on) return apply(pending.to);
			if (stored.mode !== 'auto' || pending || due || heldUntil !== null) return { changed: false };
			const times = deps.times?.() ?? { peakAt: PEAK_AT, lateAt: LATE_AT };
			const to = clockPhase(deps.localMinutes(now), times.peakAt, times.lateAt);
			if (ORDER.indexOf(to) <= ORDER.indexOf(stored.phase)) return { changed: false };
			const askedOf = deps.host() ?? autoBy;
			if (!askedOf) {
				// Nobody to ask: it just switches, after the song if one is on.
				if (!stage.on) return apply(to);
				due = to;
				return { changed: false };
			}
			pendingAuto = true;
			pending = { to, askedAt: iso(now), switchesAt: iso(now + PROMPT_MS), askedOf };
			return { changed: true, prompt: pending };
		}
	};
	return phases;
}

export type Phases = ReturnType<typeof createPhases>;

/** D-22's `PhaseState` on the wire, as the endpoints answer it. Never whom a prompt asks (DL-BLD-67). */
export function phaseState(v: PhaseView): PhaseState {
	const p = v.pending;
	return {
		phase: v.phase,
		mode: v.mode,
		lastCall: v.lastCall,
		...(v.heldUntil !== null && { heldUntil: new Date(v.heldUntil).toISOString() }),
		...(p && { pending: { to: p.to, askedAt: p.askedAt, switchesAt: p.switchesAt } })
	};
}
