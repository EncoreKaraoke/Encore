// G-10 Report a lyrics problem: the pure parts (the reason's wire kind, the request body, what an answer means),
// unit-tested once (D-29).
import type { LyricsReportKind } from '$lib/contract/admin-http';
import type { ApiResult } from '$lib/party/api';

export type Reason = 'words' | 'timing' | 'version' | 'other';
export const REASONS: readonly Reason[] = ['words', 'timing', 'version', 'other'];

/** §7: `version` goes on the wire as `wrong-song`; the rest as named. */
export const kindOf = (r: Reason): LyricsReportKind => (r === 'version' ? 'wrong-song' : r);

/** The body: the note trimmed, and the line the guest was on (#3632); each left out when empty (§7, §11). */
export function reportBody(
	r: Reason,
	note: string,
	line: string | null = null
): { kind: LyricsReportKind; note?: string; line?: string } {
	const n = note.trim();
	const l = line?.trim();
	return { kind: kindOf(r), ...(n ? { note: n } : {}), ...(l ? { line: l } : {}) };
}

/** An answer: sent (ok, or `409 duplicate`, which D-29 says to show as sent), else failed. */
export const sentFrom = (res: ApiResult<unknown>): boolean => res.ok || res.code === 'duplicate';
