// S-02 (AR-28): both `handleError` hooks. An unexpected failure is logged as one line under a request id, and the error
// page is told only that id: never the stack, the thrown message or a file path.
import { uuid } from './uuid';

/** A thrown value as one log line: `name: message`, cut at the first newline. No stack, and none of what a message
 *  carries after it, such as drizzle's `params:` line with a failed query's names and token hashes (#4631). A
 *  wrapped error's cause (the driver's own, e.g. `SQLiteError: database or disk is full`) follows on the same line. */
export function errorLine(error: unknown): string {
	const first = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).split('\n')[0]!;
	const cause = error instanceof Error && error.cause !== undefined ? ` (cause: ${first(error.cause)})` : '';
	return first(error) + cause;
}

export function reportError(
	error: unknown,
	where: { route: string; status: number },
	log: (line: string) => void,
	id: () => string = uuid
): { message: 'internal'; requestId: string } {
	const requestId = id();
	log(`error requestId=${requestId} route=${where.route} status=${where.status} ${errorLine(error)}`);
	return { message: 'internal', requestId };
}
