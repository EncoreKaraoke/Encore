// Reactions for the song on now (03 D-06, NEW-08): who cheered, counted in people and in cheers, and the newest bursts
// for the TV. Never refused for volume; the room shows the count as `publish` last took it, once a second (room-ops.ts).
// See docs/SERVER.md#the-socket-protocol. `now` is injected so a test drives the clock.

import type { ErrorCode } from '../../contract/errors';
import type { ReactionKind } from '../../contract/ops';
import type { PersonRef } from '../../contract/roles';
import type { CheerSender, Cheers, ReactionBurst } from '../../contract/state';

/** Bursts a snapshot or delta carries (D-06). */
export const RECENT_MAX = 8;
/** NEW-08: the room hears the count at most this often. */
export const CHEER_TICK_MS = 1000;
/** #6331: a cheer for the song that just left the stage still lands this long after: the phone's batch (300 ms) and
 *  the network can be behind the handoff. */
export const CHEER_GRACE_MS = 2000;

export interface Cheerer {
	/** The person's id once kept, else their singer id: one key per person, whichever device taps. */
	key: string;
	by: PersonRef;
	firstName: string;
}

export const EMPTY_CHEERS: Cheers = { people: 0, cheering: [], recent: [] };

export interface ReactContext {
	/** From the session at upgrade, never from the frame. */
	actorSingerId: string | undefined;
	/** The turn on stage and its singers, or null when nothing is on. A paused song is still on stage, so a cheer
	 *  tapped during a pause still lands; refusing it would drop the taps unseen. */
	onStage: { turnId: string; singerIds: string[] } | null;
	/** The song on stage waits for its singer's Start (G-27 §4, #5133): nothing to cheer yet. */
	intro?: boolean;
	/** `room.settings.tvOnScreen.cheers` (today's `tvReactions`). */
	enabled: boolean;
	/** The turn that last left the stage, its singers and when (#6331), and the time now. */
	justEnded?: { turnId: string; singerIds: string[]; endedAt: number } | null;
	now?: number;
}

/** True for a cheer pressed for the song that left the stage under `CHEER_GRACE_MS` ago (#6331). Without a time it
 *  is never late: the grace can't be measured, so it fails closed (#6343). */
function isLate(turnId: string, ctx: ReactContext): boolean {
	const j = ctx.justEnded;
	if (!j || ctx.now === undefined) return false;
	return j.turnId === turnId && ctx.onStage?.turnId !== turnId && ctx.now - j.endedAt <= CHEER_GRACE_MS;
}

/** Why a `react` op is refused before it is counted, or null (D-06 Auth). */
export function reactRefusal(turnId: string, ctx: ReactContext): ErrorCode | null {
	if (!ctx.actorSingerId) return 'not_joined';
	if (!ctx.enabled) return 'forbidden';
	const turn = isLate(turnId, ctx) ? ctx.justEnded! : ctx.onStage;
	if (!turn || (turn === ctx.onStage && ctx.intro)) return 'forbidden';
	if (turn.turnId !== turnId) return 'stale';
	// The phone shows no reactions to the singer; this keeps a stale phone from cheering itself.
	if (turn.singerIds.includes(ctx.actorSingerId)) return 'forbidden';
	return null;
}

/** One `react` op (#5428): refused with its code, or counted in `tally` and `record`ed for the night. A late one
 *  (#6331) is only `record`ed: the tally is the song on now's. `who` is null only for a socket with no singer, which
 *  `reactRefusal` refuses first. */
export function cheerOnce(
	tally: Pick<ReturnType<typeof createCheers>, 'react'>,
	op: { turnId: string; kind: ReactionKind; n?: number },
	ctx: ReactContext,
	who: Cheerer | null,
	record: (turnId: string, by: PersonRef, n: number, late: boolean) => void
): ErrorCode | null {
	const code = reactRefusal(op.turnId, ctx);
	if (code) return code;
	const n = op.n ?? 1;
	const late = isLate(op.turnId, ctx);
	if (!late) tally.react(op.turnId, who!, op.kind, n);
	record(op.turnId, who!.by, n, late);
	return null;
}

interface Tally {
	turnId: string | null;
	// A person who cheers again moves to the end, so the last two are the newest; `at` stays their first cheer.
	people: Map<string, { firstName: string; at: number }>;
	recent: ReactionBurst[];
	kinds: Partial<Record<ReactionKind, number>>;
	senders: Map<string, CheerSender>;
	total: number;
}

const emptyTally = (turnId: string | null): Tally => ({
	turnId,
	people: new Map(),
	recent: [],
	kinds: {},
	senders: new Map(),
	total: 0
});
const copyOf = (t: Tally): Tally => ({
	...t,
	people: new Map(t.people),
	kinds: { ...t.kinds },
	senders: new Map(t.senders)
});

export function createCheers(now: () => number = Date.now) {
	/** Every cheer as it lands. */
	let live = emptyTally(null);
	/** What the room is shown: `live` as `publish` last took it. */
	let shown = emptyTally(null);

	function forgetIn(t: Tally, gone: Set<string>): boolean {
		const theirs = (b: ReactionBurst) => gone.has(b.by.singerId) || (!!b.by.personId && gone.has(b.by.personId));
		const had = [...gone].some((k) => t.people.has(k)) || t.recent.some(theirs);
		for (const k of gone) {
			t.people.delete(k);
			t.total -= t.senders.get(k)?.n ?? 0;
			t.senders.delete(k);
		}
		t.recent = t.recent.filter((b) => !theirs(b));
		return had;
	}

	return {
		/** `n` cheers of one kind from one person. Never refused (NEW-08). */
		react(id: string, who: Cheerer, kind: ReactionKind, n = 1): void {
			if (id !== live.turnId) live = emptyTally(id);
			const t = now();
			const at = new Date(t).toISOString();
			const first = live.people.get(who.key)?.at ?? t;
			live.people.delete(who.key);
			live.people.set(who.key, { firstName: who.firstName, at: first });
			live.recent = [...live.recent, { kind, by: who.by, at }].slice(-RECENT_MAX);
			live.kinds = { ...live.kinds, [kind]: (live.kinds[kind] ?? 0) + n };
			const sent = live.senders.get(who.key)?.n ?? 0;
			live.senders.delete(who.key);
			live.senders.set(who.key, { by: who.by, firstName: who.firstName, n: sent + n, at });
			live.total += n;
		},

		/** The room is shown the count as it is now. False when it already was. */
		publish(): boolean {
			const moved = live.turnId !== shown.turnId || live.total !== shown.total || live.recent !== shown.recent;
			shown = copyOf(live);
			return moved;
		},

		/** The tally as it is now: the function puts it back, for a reaction whose command threw (#5721). */
		saved(): () => void {
			const was = { live: copyOf(live), shown: copyOf(shown) };
			return () => void ({ live, shown } = was);
		},

		/** Delete me: these person keys leave the count, the names and the bursts now. True when one was there. */
		forget(keys: string[]): boolean {
			const gone = new Set(keys);
			const had = forgetIn(live, gone);
			return forgetIn(shown, gone) || had;
		},

		/** The people who cheered the turn, by key, with when they first did. */
		cheerers(id: string): Map<string, number> {
			return id === live.turnId ? new Map([...live.people].map(([k, v]) => [k, v.at])) : new Map();
		},

		/** The turn's count as last published, people capped at `cap` (here minus the singers, party.js `cap()`), with
		 *  the 2 newest names. */
		view(id: string | null, cap: number): Cheers {
			if (!id || id !== shown.turnId || shown.people.size === 0) return EMPTY_CHEERS;
			const cheering = [...shown.people.values()]
				.slice(-2)
				.reverse()
				.map((p) => p.firstName);
			return {
				people: Math.min(shown.people.size, Math.max(0, cap)),
				cheering,
				recent: shown.recent,
				total: shown.total,
				kinds: shown.kinds,
				senders: [...shown.senders.values()]
			};
		}
	};
}
