// G-01 Join, name and colour: the pure parts (which view a preview answer means, the clash check, "I'm someone
// else"), unit-tested once. The page and its load hand these their inputs.
import { NAME_MAX, type JoinPreview } from '$lib/contract/join';

/** What `/join/[code]` shows, from the preview's answer (D-33, G-01 §1). */
export type JoinView = 'name' | 'expired' | 'ended' | 'full' | 'wrong' | 'rate';

/** The load's streamed answer: the view, and the preview when there is one. */
export interface JoinLookup {
	view: JoinView;
	preview: JoinPreview | null;
}

/** G-01 §5: the preview has taken this long, so "Finding the party…" shows (the S-04 rule), then "Still looking…". */
export const FINDING_MS = 300;
export const SLOW_MS = 5_000;

/** G-01 §7: the wait before the next read after `fails` failed ones in a row: 3 s, doubling, at most 30 s. */
export const retryDelay = (fails: number): number => Math.min(3_000 * 2 ** Math.max(0, fails - 1), 30_000);

/** `full`: the preview's own flag (D-18, S-11): it answers 200 for a full party, so its cap and name come with it. */
export function viewOf(status: number, code: string | undefined, full = false): JoinView | 'error' {
	if (status >= 200 && status < 300) return full ? 'full' : 'name';
	if (status === 410) return code === 'code_expired' ? 'expired' : 'ended';
	if (status === 409) return 'full';
	if (status === 404 || status === 400) return 'wrong';
	if (status === 429) return 'rate';
	return 'error';
}

/** Names compare without case or spaces ("priya", " Priya "). */
const key = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** The name already here tonight that the typed one matches, if any (G-01 §6, live against `preview.names`). */
export function clashOf(typed: string, names: readonly string[]): string | null {
	const k = key(typed);
	if (!k) return null;
	return names.find((n) => key(n) === k) ?? null;
}

/** G-03 §5: a returning join this phone can't make as itself goes to G-01's name view with the name filled in: the
 *  device no longer proves the person (401), or someone else took the name tonight (409, the clash plate asks). */
export const returnFallsToName = (code: string | undefined): boolean => code === 'not_joined' || code === 'duplicate';

/** "That's me" joined as `me` (the server's answer, from this phone's cookies): its name when that isn't the one on
 *  the plate, so the toast can say who you're in as; null when they match (case and spaces aside) or nothing came. */
export function joinedAs(me: string | undefined, plate: string | null): string | null {
	if (!me || (plate && key(me) === key(plate))) return null;
	return me;
}

/** "I'm someone else": the name plus " B", cut so it still fits the field (app.js:2202, `maxlength` 16). */
export const someoneElse = (name: string): string => `${name.trim().slice(0, NAME_MAX - 2)} B`;
