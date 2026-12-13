// #3890: SvelteKit matches a route on the decoded path, so the guard must read it decoded too.
import { afterEach, expect, test } from 'bun:test';
import { guardLoad } from '$lib/server/route-guard';
import { routeEvent } from './http/route-event';

const APP_KEY = Symbol.for('encore.app');

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function installApp() {
	const app = {
		activeRoomId: 'r1',
		now: () => 1_700_000_000_000,
		rooms: { endedAt: () => null, endedPaused: () => false, startedAt: () => 1, endAfter: () => null },
		singers: { bySessionToken: () => undefined },
		state: { entries: [] }
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
}

function whereTo(path: string): string | null {
	try {
		guardLoad(routeEvent({ cookies: { get: () => undefined }, url: new URL(path, 'http://192.168.1.20:3000') }));
		return null;
	} catch (e) {
		const r = e as { status?: number; location?: string };
		if (r.status === 303) return r.location ?? null;
		throw e;
	}
}

test('an unjoined phone on /line is sent to join', () => {
	installApp();
	expect(whereTo('/line')).toStartWith('/join');
});

test('an unjoined phone on a percent-encoded room route is sent to join too', () => {
	installApp();
	for (const p of ['/%6Cine', '/%6Eow', '/playlist%73']) expect(whereTo(p), p).toStartWith('/join');
});

test('a reserved escape stays encoded, as the router keeps it: /song%2Fx is one segment, a 404, never guarded', () => {
	installApp();
	expect(whereTo('/song/x')).toStartWith('/join');
	expect(whereTo('/song%2Fx')).toBeNull();
});

test('a malformed escape is guarded as written, never thrown', () => {
	installApp();
	expect(whereTo('/%E0%A4%A')).toBeNull();
});
