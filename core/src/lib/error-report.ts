// S-02 (AR-28): both `handleError` hooks. An unexpected failure is logged as one line under a request id, and the error
// page is told only that id: never the stack, the thrown message or a file path.
import { uuid } from './uuid';

export function reportError(
	error: unknown,
	where: { route: string; status: number },
	log: (line: string) => void,
	id: () => string = uuid
): { message: 'internal'; requestId: string } {
	const requestId = id();
	const what = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
	log(`error requestId=${requestId} route=${where.route} status=${where.status} ${what.split('\n')[0]}`);
	return { message: 'internal', requestId };
}
