// G-10 Report a lyrics problem: the pure parts (the reason's wire kind, the request body, what an answer means),
// unit-tested once (D-29).
import type { LyricsReportKind } from '$lib/contract/admin-http';

export type Reason = 'words' | 'timing' | 'version' | 'other';
export const REASONS: readonly Reason[] = ['words', 'timing', 'version', 'other'];

/** §7: `version` goes on the wire as `wrong-song`; the rest as named. */
export const kindOf = (r: Reason): LyricsReportKind => (r === 'version' ? 'wrong-song' : r);

/** The body: the note trimmed, and left out when empty (§7, §11). */
export function reportBody(r: Reason, note: string): { kind: LyricsReportKind; note?: string } {
	const n = note.trim();
	return n ? { kind: kindOf(r), note: n } : { kind: kindOf(r) };
}

/** An answer: sent (ok, or `409 duplicate`, which D-29 says to show as sent), else failed. */
export const sentFrom = (status: number): boolean => (status >= 200 && status < 300) || status === 409;
