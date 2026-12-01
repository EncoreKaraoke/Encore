// The ROOM scope's load: `settings`, plus the host's Ready for tonight count. No control here reads the singer, the
// join address or the worker catalogue, so none of those is serialised into this page. See $lib/server/settings-gate for why each scope route
// loads for itself rather than through a `+layout.server.ts`.
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { settingsLock } from '$lib/server/settings-gate';
import { readyFacts } from '$lib/server/ready';
import { readyRows, type ReadyRow } from '$lib/ready';

export const load: PageServerLoad = async (event) => {
	// Throws the join redirect for a visitor who is neither the host nor joined.
	const locked = settingsLock(event);

	const app = getApp();
	return {
		settings: app.settings.getEffective(app.activeRoomId),
		locked,
		// The host's Ready for tonight row shows a count (#1468), read from the same rows that page shows.
		ready: locked ? null : readyCount(readyRows(await readyFacts(app)))
	};
};

function readyCount(rows: ReadyRow[]): { green: number; red: number; total: number } {
	return {
		green: rows.filter((r) => r.state === 'green').length,
		red: rows.filter((r) => r.state === 'red').length,
		total: rows.length
	};
}
