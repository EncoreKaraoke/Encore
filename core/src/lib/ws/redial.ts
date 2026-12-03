// A phone's fresh handshake on purpose (#1495): the server reads this browser's cookies only at the upgrade, so a session
// that changed under an open socket (the host key unlocked) needs a new socket to count. Imported by /host alone, so it
// ships in that page's chunk: never in `/` or the TV (which never becomes host). A guard test pins that.
// Types only from the client: a value import makes the shared chunk export it to /host's, which costs `/` and the TV.
import type { MinimalSocket, WsClient } from './client';

/** The retry's wait: the first step of the client's RECONNECT_BACKOFF_MS (a test holds them equal). */
export const RETRY_MS = 250;

export interface RedialOptions {
	/** The room socket's own URL by default. */
	url?: string;
	connect?: (url: string) => MinimalSocket;
	setTimeoutFn?: (fn: () => void, ms: number) => unknown;
	/** How long the new socket may stay silent before it is dropped: the client's liveness window. */
	deadlineMs?: number;
	/** Tries left after this one when the new socket fails. */
	retries?: number;
}

/**
 * Make before break: the new socket says hello while the old one carries on, and the client adopts it on its first
 * answer, so the server never sees this phone with no socket (no away blip). A new socket that closes or stays silent
 * is dropped, the old one goes on, and one more try follows on the normal backoff, so a new host's seek is not left dead.
 */
export function redial(client: WsClient, o: RedialOptions = {}): void {
	const {
		url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`,
		connect = (u: string) => new WebSocket(u) as unknown as MinimalSocket,
		setTimeoutFn = (fn: () => void, ms: number) => setTimeout(fn, ms),
		deadlineMs = 10_000,
		retries = 1
	} = o;
	if (!client.connected) return client.wake();
	const next = connect(url);
	let settled = false;
	const fail = () => {
		if (settled) return;
		settled = true;
		next.onopen = next.onclose = next.onmessage = null;
		try {
			next.close();
		} catch {
			// already gone
		}
		if (retries > 0) setTimeoutFn(() => redial(client, { ...o, retries: retries - 1 }), RETRY_MS);
	};
	// A hello with no epoch is answered with a whole snapshot, which the client adopts as this socket's first frame.
	// Sent from onopen, so the socket is open.
	next.onopen = () => next.send(JSON.stringify({ t: 'hello' }));
	next.onclose = fail;
	next.onmessage = (ev) => {
		if (settled) return;
		settled = true;
		// Only this redial's own socket, once: `settled` keeps a late or second frame from adopting it again.
		client.adopt(next, ev.data);
		// Refused (the client closed or dropped meanwhile): this socket is nobody's, so it goes.
		if (!client.connected) next.close();
	};
	setTimeoutFn(fail, deadlineMs);
}
