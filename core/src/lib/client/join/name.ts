// G-01 Join, name and colour: the pure parts (which view a preview answer means, the clash check, "I'm someone
// else"), unit-tested once. The page and its load hand these their inputs.
import { guestNameKey, NAME_MAX, type JoinPreview } from '$lib/contract/join';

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

/** Names compare as the server's name check does (`guestNameKey`, D-34): case and runs of spaces folded ("priya",
 *  " Priya "), so "Al Ex" is not "Alex" here either (#5304). */
const key = (s: string) => guestNameKey(s.trim());

/** The typed name cut to `NAME_MAX` UTF-16 units, never through a surrogate pair (#5304). */
export function cutName(s: string): string {
	const cut = s.slice(0, NAME_MAX);
	return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** #5303: S-11 from a refused join gives way when Try again could not send that join again (the name now clashes, and
 *  the name view's plate asks), or when the refreshed view is no party to join (S-11 §11: changed or wrong wins). */
export function fullGivesWay(fullAt: { returning: boolean } | null, clash: string | null, view: JoinView): boolean {
	return !!fullAt && ((!fullAt.returning && !!clash) || view === 'expired' || view === 'wrong');
}

/** The name already here tonight that the typed one matches, if any (G-01 §6, live against `preview.names`). */
export function clashOf(typed: string, names: readonly string[]): string | null {
	const k = key(typed);
	if (!k) return null;
	return names.find((n) => key(n) === k) ?? null;
}

/** G-03 §5: a returning join this phone can't make as itself goes to G-01's name view with the name filled in: the
 *  device no longer proves the person (401), or someone else took the name tonight (409, the clash plate asks). */
export const returnFallsToName = (code: string | undefined): boolean => code === 'not_joined' || code === 'duplicate';

/** The name a `409 duplicate` says is taken (`detail.name`), else the one sent (#4996, #5322). */
export const takenName = (said: unknown, sent: string): string => (typeof said === 'string' && said ? said : sent);

/** "That's me" joined as `me` (the server's answer, from this phone's cookies): its name when that isn't the one on
 *  the plate, so the toast can say who you're in as; null when they match (case and spaces aside) or nothing came. */
export function joinedAs(me: string | undefined, plate: string | null): string | null {
	if (!me || (plate && key(me) === key(plate))) return null;
	return me;
}

/** "I'm someone else": the name plus " B", cut so it still fits the field (app.js:2202, `maxlength` 16). */
export const someoneElse = (name: string): string => `${name.trim().slice(0, NAME_MAX - 2)} B`;
