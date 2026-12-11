// A hub refusal (#3956): the D-01 `reject` code beside the old wire's `op:reject` text, so neither is read off the other.

import type { ErrorCode } from '../../contract/errors';

export interface Refusal {
	readonly code: ErrorCode;
	/** Human-readable, for logs and the server's own callers; no client reads it, so `code` is what a phone acts on. */
	readonly reason: string;
	readonly detail?: Record<string, string>;
}

export const refuse = (code: ErrorCode, reason: string, detail?: Record<string, string>): Refusal =>
	detail ? { code, reason, detail } : { code, reason };

/** The turn is gone, or no longer in the line: the phone's copy is behind the room. */
export const unknownEntry = (id: string): Refusal => refuse('stale', `unknown entry: ${id}`);
export const NOT_WAITING: Refusal = refuse('stale', 'that song is not waiting');
/** The refusal an owner-only op gets from anyone else. */
export const NOT_YOURS = 'only the singer can change this entry';
export const notYours: Refusal = refuse('not_yours', NOT_YOURS);
