// A refused room op. The D-01 `reject` code is set where the refusal is made, never read back off `reason` (the old
// wire's wording), so rewording one cannot change its code. See docs/SERVER.md, the socket protocol.

import type { ErrorCode } from '../../contract/errors';

export interface Refusal {
	code: ErrorCode;
	/** The old wire's `op:reject.reason`; the phone parses some of these (hub.ts `ON_DECK_HELD`, `unknown media:`). */
	reason: string;
	detail?: Record<string, string>;
}

export const refuse = (code: ErrorCode, reason: string, detail?: Record<string, string>): Refusal =>
	detail ? { code, reason, detail } : { code, reason };

export const unknownEntry = (id: string): Refusal => refuse('stale', `unknown entry: ${id}`);

/** A waiting-only op on a turn that is on stage or done. */
export const NOT_WAITING = refuse('stale', 'that song is not waiting');
