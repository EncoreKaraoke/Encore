// Reactions for the song on now (03 D-06, NEW-08): who cheered, counted in people and in cheers, and the newest bursts
// for the TV. Never refused for volume; the room shows the count as `publish` last took it, once a second (room-ops.ts).
// See docs/SERVER.md#the-socket-protocol. `now` is injected so a test drives the clock.

import type { ErrorCode } from '../../contract/errors';
import type { CheerKind, SentCheer } from '../../contract/ops';
import type { PersonRef } from '../../contract/roles';
import type { CheerSender, Cheers, ReactionBurst } from '../../contract/state';

/** Bursts a snapshot or delta carries (D-06). */
export const RECENT_MAX = 8;
/** NEW-08: the room hears the count at most this often. */
export const CHEER_TICK_MS = 1000;
/** NEW-01: the different cheers a person's recent row keeps. */
export const SENT_MAX = 4;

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
}

/** Why a `react` op is refused before it is counted, or null (D-06 Auth). */
export function reactRefusal(turnId: string, ctx: ReactContext): ErrorCode | null {
	if (!ctx.actorSingerId) return 'not_joined';
	if (!ctx.enabled || !ctx.onStage || ctx.intro) return 'forbidden';
	if (ctx.onStage.turnId !== turnId) return 'stale';
	// The phone shows no reactions to the singer; this keeps a stale phone from cheering itself.
	if (ctx.onStage.singerIds.includes(ctx.actorSingerId)) return 'forbidden';
	return null;
}

/** One `react` op (#5428): refused with its code, or counted in `tally` and `record`ed for the night. `who` is null
 *  only for a socket with no singer, which `reactRefusal` refuses first. */
export function cheerOnce(
	tally: Pick<ReturnType<typeof createCheers>, 'react'>,
	op: { turnId: string; kind: CheerKind; emoji?: string; n?: number },
	ctx: ReactContext,
	who: Cheerer | null,
	record: (turnId: string, by: PersonRef, n: number) => void
): ErrorCode | null {
	// An emoji is a cheer like the built-ins (NEW-01): the room's one Cheers switch allows or refuses it (NG-073).
	const code = reactRefusal(op.turnId, ctx);
	if (code) return code;
	const n = op.n ?? 1;
	tally.react(op.turnId, who!, op.kind, n, op.emoji);
	record(op.turnId, who!.by, n);
	return null;
}

interface Tally {
	turnId: string | null;
	// A person who cheers again moves to the end, so the last two are the newest; `at` stays their first cheer.
	people: Map<string, { firstName: string; at: number }>;
	recent: ReactionBurst[];
	kinds: Partial<Record<CheerKind, number>>;
	/** Each person's share of `kinds`, so Delete me takes their cheers out of it too. Never published. */
	theirKinds: Map<string, Partial<Record<CheerKind, number>>>;
	senders: Map<string, CheerSender>;
	total: number;
}

const sameCheer = (a: SentCheer, b: SentCheer) =>
	a.kind === b.kind && (a.kind !== 'emoji' || a.emoji === (b as { emoji: string }).emoji);

const emptyTally = (turnId: string | null): Tally => ({
	turnId,
	people: new Map(),
	recent: [],
	kinds: {},
	theirKinds: new Map(),
	senders: new Map(),
	total: 0
});
const copyOf = (t: Tally): Tally => ({
	...t,
	people: new Map(t.people),
	kinds: { ...t.kinds },
	theirKinds: new Map(t.theirKinds),
	senders: new Map(t.senders)
});

export function createCheers(now: () => number = Date.now) {
	/** Every cheer as it lands. */
	let live = emptyTally(null);
	/** What the room is shown: `live` as `publish` last took it. */
	let shown = emptyTally(null);
	/** NEW-01: each person's recent row, newest first, kept across songs. shortcut: room memory, so a restart
	 *  empties it; give it a column when a phone needs it to outlive the box. */
	let rows = new Map<string, SentCheer[]>();

	function forgetIn(t: Tally, gone: Set<string>): boolean {
		const theirs = (b: ReactionBurst) => gone.has(b.by.singerId) || (!!b.by.personId && gone.has(b.by.personId));
		const had = [...gone].some((k) => t.people.has(k)) || t.recent.some(theirs);
		for (const k of gone) {
			t.people.delete(k);
			t.total -= t.senders.get(k)?.n ?? 0;
			t.senders.delete(k);
			const share = t.theirKinds.get(k);
			if (share) {
				const kinds = { ...t.kinds };
				for (const [kind, n] of Object.entries(share) as [CheerKind, number][]) {
					const left = (kinds[kind] ?? 0) - n;
					if (left > 0) kinds[kind] = left;
					else delete kinds[kind];
				}
				t.kinds = kinds;
				t.theirKinds.delete(k);
			}
		}
		t.recent = t.recent.filter((b) => !theirs(b));
		return had;
	}

	return {
		/** `n` cheers of one kind from one person, an emoji cheer with its `emoji`. Never refused (NEW-08). True when
		 *  their recent row changed. */
		react(id: string, who: Cheerer, kind: CheerKind, n = 1, emoji?: string): boolean {
			if (id !== live.turnId) live = emptyTally(id);
			const t = now();
			const at = new Date(t).toISOString();
			const first = live.people.get(who.key)?.at ?? t;
			live.people.delete(who.key);
			live.people.set(who.key, { firstName: who.firstName, at: first });
			const burst: ReactionBurst = kind === 'emoji' ? { kind, emoji, by: who.by, at } : { kind, by: who.by, at };
			live.recent = [...live.recent, burst].slice(-RECENT_MAX);
			live.kinds = { ...live.kinds, [kind]: (live.kinds[kind] ?? 0) + n };
			const mine = live.theirKinds.get(who.key) ?? {};
			live.theirKinds.set(who.key, { ...mine, [kind]: (mine[kind] ?? 0) + n });
			const sent = live.senders.get(who.key)?.n ?? 0;
			live.senders.delete(who.key);
			live.senders.set(who.key, { by: who.by, firstName: who.firstName, n: sent + n, at });
			live.total += n;
			const cheer: SentCheer = kind === 'emoji' ? { kind, emoji: emoji! } : { kind };
			const row = rows.get(who.key) ?? [];
			if (row[0] && sameCheer(row[0], cheer)) return false;
			rows.set(who.key, [cheer, ...row.filter((c) => !sameCheer(c, cheer))].slice(0, SENT_MAX));
			return true;
		},

		/** NEW-01: a person's recent row, newest first; empty before their first cheer. */
		sentBy(key: string): SentCheer[] {
			return rows.get(key) ?? [];
		},

		/** The room is shown the count as it is now. False when it already was. */
		publish(): boolean {
			const moved = live.turnId !== shown.turnId || live.total !== shown.total || live.recent !== shown.recent;
			shown = copyOf(live);
			return moved;
		},

		/** The tally as it is now: the function puts it back, for a reaction whose command threw (#5721). */
		saved(): () => void {
			const was = { live: copyOf(live), shown: copyOf(shown), rows: new Map(rows) };
			return () => void ({ live, shown, rows } = was);
		},

		/** Delete me: these person keys leave the count, the names and the bursts now. True when one was there. */
		forget(keys: string[]): boolean {
			const gone = new Set(keys);
			for (const k of gone) rows.delete(k);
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
