// The seam between SvelteKit routes and the WS hub, which share ONE Bun process, so this module-level instance is deliberately the single source of truth. See docs/SERVER.md#authority-and-the-hub.

import { APP_KEY, type GlobalWithApp } from './app-key';
import type { EncoreApp } from './app-type';
import { deleteSongNow, roomSyncOf, serverHub } from './app-wiring';
import { composeApp } from './compose';
import { queueIdle } from './media/up-for-grabs';
import { publishQueue } from './realtime/player';
import { mergeSongs } from './media/same-song';
import type { ServerEvent } from '../contract';

// The app's shape and its wiring live in their own modules, so `compose.ts` builds it without importing this file.
export type { EncoreApp } from './app-type';
export {
	buildHubDeps,
	deleteSongNow,
	forActor,
	roomSyncOf,
	serverHub,
	tonightSingers,
	type HubApp,
	type HubDepsActor,
	type HubDepsPerFrame
} from './app-wiring';

// The singleton's slot is app-key.ts's (#3906); nothing else reads it: a module is handed the app it needs (#5430).
/** Idempotent — repeated calls return the same instance. */
export function getApp(): EncoreApp {
	const g = globalThis as GlobalWithApp;
	if (g[APP_KEY]) return g[APP_KEY];

	const app = composeApp();
	g[APP_KEY] = app;
	return g[APP_KEY]!;
}

/** The host's "Same song?" merge: `dropId` becomes `keepId` everywhere, then is deleted. */
export function mergeSongsNow(app: EncoreApp, keepId: string, dropId: string) {
	return mergeSongs(
		{
			mediaById: app.mediaById,
			pendingDeletes: app.pendingDeletes,
			state: app.state,
			moveHistory: (keep, drop) => app.media.moveHistory(keep, drop),
			publishQueue: () => publishQueue(serverHub(app)),
			remove: (id) => deleteSongNow(app, id)
		},
		keepId,
		dropId
	);
}

/** The statuses that can change whether a song is offerable: progress ticks between them cannot. */
const READINESS = new Set<string>(['queued', 'ready', 'failed', 'canceled']);

/** server.ts calls this at boot to route broadcasts through Bun.serve's native pub/sub. */
export function setPublish(fn: (e: ServerEvent) => void): void {
	const app = getApp();
	// Up for grabs rides `queue:sync`, and a queue change sends only a patch, so the queue going empty sends one sync.
	// So does a song's readiness changing while it is empty: a shown song that stops being offerable is replaced then.
	let idle = queueIdle(app.state);
	app.publish = (e) => {
		fn(e);
		const now = queueIdle(app.state);
		if (now && !idle) fn(roomSyncOf(app, { emptied: true }));
		else if (now && e.type === 'media:status' && READINESS.has(e.status)) fn(roomSyncOf(app));
		idle = now;
	};
}
