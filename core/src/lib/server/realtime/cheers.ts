// Reactions for the song on now (03 D-06): who cheered, counted in people, and the newest bursts for the TV. See
// docs/SERVER.md#the-socket-protocol. `now` is injected so a test drives the clock.

import type { ErrorCode } from '../../contract/errors';
import type { ReactionKind } from '../../contract/ops';
import type { PersonRef } from '../../contract/roles';
import type { Cheers, ReactionBurst } from '../../contract/state';
import { cheer } from '../../design/tokens';

/** After this many accepted taps inside `COOLDOWN_WINDOW_MS`, one person rests for `COOLDOWN_MS`: the token the phone's
 *  own "Nice!" rest reads (02 C10, `client/cheer/useCheerCooldown.svelte.ts`), so the server agrees with it. */
export const COOLDOWN_TAPS = cheer['cooldown-taps'];
export const COOLDOWN_WINDOW_MS = 3000;
export const COOLDOWN_MS = 2000;
/** Bursts a snapshot or delta carries (D-06). */
export const RECENT_MAX = 8;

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
	op: { turnId: string; kind: ReactionKind },
	ctx: ReactContext,
	who: Cheerer | null,
	record: (turnId: string, by: PersonRef) => void
): ErrorCode | null {
	const code =
		reactRefusal(op.turnId, ctx) ?? (tally.react(op.turnId, who!, op.kind) === 'cooldown' ? 'cooldown' : null);
	if (!code) record(op.turnId, who!.by);
	return code;
}

export function createCheers(now: () => number = Date.now) {
	let turnId: string | null = null;
	// A person who cheers again moves to the end, so the last two are the newest; `at` stays their first cheer.
	let people = new Map<string, { firstName: string; at: number }>();
	let recent: ReactionBurst[] = [];
	let taps = new Map<string, { at: number[]; restUntil: number }>();

	function onTurn(id: string): void {
		if (id === turnId) return;
		turnId = id;
		people = new Map();
		recent = [];
		taps = new Map();
	}

	return {
		/** One tap. `cooldown` once this person has had `COOLDOWN_TAPS` accepted inside the window. */
		react(id: string, who: Cheerer, kind: ReactionKind): 'ok' | 'cooldown' {
			onTurn(id);
			const t = now();
			const mine = taps.get(who.key) ?? { at: [], restUntil: 0 };
			if (t < mine.restUntil) return 'cooldown';
			mine.at = [...mine.at.filter((at) => t - at < COOLDOWN_WINDOW_MS), t];
			if (mine.at.length >= COOLDOWN_TAPS) mine.restUntil = t + COOLDOWN_MS;
			taps.set(who.key, mine);
			const first = people.get(who.key)?.at ?? t;
			people.delete(who.key);
			people.set(who.key, { firstName: who.firstName, at: first });
			recent = [...recent, { kind, by: who.by, at: new Date(t).toISOString() }].slice(-RECENT_MAX);
			return 'ok';
		},

		/** The tally as it is now: the function puts it back, for a reaction whose command threw (#5721). */
		saved(): () => void {
			const was = { turnId, people: new Map(people), recent, taps: new Map([...taps].map(([k, v]) => [k, { ...v }])) };
			return () => void ({ turnId, people, recent, taps } = was);
		},

		/** Delete me: these person keys leave the count, the names and the bursts now. True when one was there. */
		forget(keys: string[]): boolean {
			const gone = new Set(keys);
			const theirs = (b: ReactionBurst) => gone.has(b.by.singerId) || (!!b.by.personId && gone.has(b.by.personId));
			const had = keys.some((k) => people.has(k)) || recent.some(theirs);
			for (const k of keys) {
				people.delete(k);
				taps.delete(k);
			}
			recent = recent.filter((b) => !theirs(b));
			return had;
		},

		/** The people who cheered the turn, by key, with when they first did. */
		cheerers(id: string): Map<string, number> {
			return id === turnId ? new Map([...people].map(([k, v]) => [k, v.at])) : new Map();
		},

		/** The turn's count, capped at `cap` (here minus the singers, party.js `cap()`), with the 2 newest names. */
		view(id: string | null, cap: number): Cheers {
			if (!id || id !== turnId) return EMPTY_CHEERS;
			const cheering = [...people.values()]
				.slice(-2)
				.reverse()
				.map((p) => p.firstName);
			return { people: Math.min(people.size, Math.max(0, cap)), cheering, recent };
		}
	};
}
