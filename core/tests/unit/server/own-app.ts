// getApp() keeps one app per process (globalThis[APP_KEY]), and bun runs every test file in one process, one file after
// another. A file that points DATA_DIR at its own folder and calls getApp() would otherwise get the app an earlier file
// built on ITS folder, with that file's rooms, seats and queue (#2970). Call this after setting DATA_DIR and before the
// first getApp(): the file builds its own app, and the one before it is put back when the file ends.
import { afterAll } from 'bun:test';
import { APP_KEY } from '$lib/server/app-key';

export function ownApp(): void {
	const g = globalThis as Record<PropertyKey, unknown>;
	const before = g[APP_KEY];
	delete g[APP_KEY];
	afterAll(() => {
		if (before === undefined) delete g[APP_KEY];
		else g[APP_KEY] = before;
	});
}
