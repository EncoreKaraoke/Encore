// #5577: one read, shared by its API handler and the page loads that show it, so a load calls the service instead of
// fetching the app's own `/api`. A fixture build answers a read from the served fixture room first (fixture-first.ts).
import type { ErrorCode } from '$lib/contract';
import type { CallerEvent } from '../http/with-caller';
import { apiFail, apiOk } from '../http/api';
import { reportError } from '../../error-report';

export type Read<T> =
	{ ok: true; data: T } | { ok: false; status: number; code: ErrorCode; retryable?: true; retryAfter?: number };

export const readOk = <T>(data: T): Read<T> => ({ ok: true, data });
export const readFail = (status: number, code: ErrorCode, retryable = false, retryAfter?: number): Read<never> => ({
	ok: false,
	status,
	code,
	...(retryable && { retryable }),
	...(retryAfter !== undefined && { retryAfter })
});

/** The handler's answer, on the 03 §1.3 envelope. */
export const readResponse = <T>(r: Read<T>): Response =>
	r.ok ? apiOk(r.data) : apiFail(r.status, r.code, r.retryable ?? false);

/** The load's answer: the data, or null for a refusal (the page shows its error line). */
export const readData = <T>(r: Read<T>): T | null => (r.ok ? r.data : null);

/** A page load's fault (a read that threw): S-02's one line under a request id, then null for the page's error line. */
export function loadFault(event: { url: URL }, error: unknown): null {
	reportError(error, { route: event.url.pathname, status: 500 }, (line) => console.error(`[core] load: ${line}`));
	return null;
}

/** A read run by a page load: its answer, or null for a throw, which is logged ({@link loadFault}). */
export function tryRead<T>(event: { url: URL }, read: () => T): T | null {
	try {
		return read();
	} catch (error) {
		return loadFault(event, error);
	}
}

/** A streamed list's answer: {@link readData}, and null for a throw too, as a failed fetch was. */
export async function readOrNull<T>(event: { url: URL }, read: () => Read<T>): Promise<T | null> {
	const r = tryRead(event, read);
	return r && readData(r);
}

/** What a read and the fixture door need from a request: the caller, and where it came from. */
export type ReadEvent = CallerEvent & { getClientAddress(): string };

/** The reads a fixture room can answer. */
export type ReadKey =
	| { kind: 'crates'; query: URLSearchParams }
	| { kind: 'crate'; id: string }
	| { kind: 'shelves'; phase: string | null }
	| { kind: 'playlists'; songId: string | null }
	| { kind: 'surprise'; not: string | null; seed: string | null }
	| { kind: 'shelf'; id: string; cursor: string | null; f: string | null }
	| { kind: 'history' }
	| { kind: 'song'; id: string }
	| { kind: 'join'; code: string };
