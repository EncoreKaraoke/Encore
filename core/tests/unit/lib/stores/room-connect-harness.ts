import { RoomLink, type RoomStatus } from '$lib/stores/room';

/*
 * "I WAS IN, I PUT MY PHONE DOWN, AND IT ASKED ME FOR THE ROOM CODE AGAIN." `connect()` read every failure of
 * `/api/me` as "not joined": a 502 from a restarting server settled a joined phone as a guest, and a network error
 * rejected `connect()` with the link stuck at `connecting`, so no later call ever asked again. Only a 401 means not
 * joined; everything else is asked again until it answers, and the status says so after UNREACHABLE_AFTER_MS.
 *
 * The link runs its REAL connect path against a real Bun WebSocket server, which also counts the sockets opened:
 * the retry must live inside the one `connect()`, never a second socket. The room-connect*.test.ts files share
 * this harness; they are split so `bun test --parallel` runs their real-time waits side by side.
 */

export const restore: (() => void)[] = [];

/** Undo every stub and stop every server; each test file runs it in `afterEach`. */
export function cleanup(): void {
	for (const fn of restore.splice(0).reverse()) fn();
}

export function stub<K extends string>(key: K, value: unknown): void {
	const g = globalThis as Record<string, unknown>;
	const had = key in g;
	const old = g[key];
	g[key] = value;
	restore.push(() => (had ? (g[key] = old) : delete g[key]));
}

export const JOINED = () => Response.json({ singer: { id: 's1', displayName: 'Maya', color: '#a78bfa' } });

export const NETWORK_DOWN = () => Promise.reject(new TypeError('Failed to fetch'));

/** A room whose `/api/me` answers from `answers` in turn (the last one repeating), with a socket server behind it. */
export function room(answers: (() => Response | Promise<Response>)[]) {
	let sockets = 0;
	const server = Bun.serve({
		port: 0,
		fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response('no', { status: 404 })),
		websocket: {
			open: () => void sockets++,
			message() {}
		}
	});
	restore.push(() => server.stop(true));
	stub('window', new EventTarget());
	stub('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
	stub('location', { protocol: 'http:', host: `127.0.0.1:${server.port}` });
	let asked = 0;
	stub('fetch', (url: string | URL) => {
		if (!String(url).startsWith('/api/me')) return Promise.resolve(Response.json({ library: [] }));
		const answer = answers[Math.min(asked++, answers.length - 1)]!;
		return Promise.resolve().then(answer);
	});
	const link = new RoomLink();
	restore.push(() => link.close());
	const seen: RoomStatus[] = [link.status];
	link.subscribe(() => {
		if (seen.at(-1) !== link.status) seen.push(link.status);
	});
	return { link, seen, asked: () => asked, sockets: () => sockets };
}
