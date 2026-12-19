// D-35: a night's date is written in the phone's zone, and a zone Intl refuses is the core's own.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { NIGHT_GAP_MS, NightLog } from '$lib/server/nights/repository';
import { zoneOrServer } from '$lib/server/nights/year';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { GET as listNights } from '$routes/api/me/nights/+server';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

test('an unknown, empty or overlong zone falls back to the core’s', () => {
	const server = new Intl.DateTimeFormat().resolvedOptions().timeZone;
	expect(zoneOrServer('Not/AZone')).toBe(server);
	expect(zoneOrServer('')).toBe(server);
	expect(zoneOrServer(null)).toBe(server);
	expect(zoneOrServer('x'.repeat(200))).toBe(server);
	expect(zoneOrServer('Asia/Tokyo')).toBe('Asia/Tokyo');
});

test('a night near midnight on Dec 31 is listed on the date of the zone `?tz=` names', async () => {
	const db = seedRows(migratedDb(), { rooms: ['room-1'] });
	const app = {
		db,
		activeRoomId: 'room-1',
		singers: new SingerRepository(db),
		nights: new NightLog(db),
		playLog: new PlayLog(db),
		people: { exists: () => true },
		workerHub: { canMake: () => true },
		mediaById: new Map([['m1', { id: 'm1', title: 'Fly Away' }]]),
		clock: 0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const theo = app.singers.create('Theo', 1, 0, 'room-1');
	// 23:30 UTC on Dec 31: 18:30 in New York, 08:30 on Jan 1 in Tokyo.
	const at = Date.parse('2026-12-31T23:30:00Z');
	app.nights.record(
		{
			roomId: 'room-1',
			singerId: theo.id,
			personId: null,
			mediaId: 'm1',
			entryId: 'e1',
			startedAt: at,
			endedAt: at + 180_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
	app.clock = at + 180_000 + NIGHT_GAP_MS;
	const date = async (tz: string) => {
		const url = new URL(`/api/me/nights?tz=${encodeURIComponent(tz)}`, ORIGIN);
		const jar = new Map([[SESSION_COOKIE, theo.sessionToken]]);
		const event = routeEvent({
			request: new Request(url, { headers: { host: '192.168.1.20:3000' } }),
			url,
			params: {},
			cookies: { get: (n: string) => jar.get(n), set: () => {}, delete: () => {} }
		}) as never;
		return (await (await listNights(event)).json()).data.nights[0].date;
	};
	expect(await date('America/New_York')).toBe('Thu 31 Dec');
	expect(await date('Asia/Tokyo')).toBe('Fri 1 Jan');
});
