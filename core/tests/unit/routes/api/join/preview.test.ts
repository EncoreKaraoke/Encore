// D-33 contract test: GET /api/join/{code} -> ApiOk<JoinPreview>, through the real handler against a real
// SingerRepository + PresenceTracker. Two properties carry over from the old preview: the people are an INTERSECTION
// (online AND in this room), and ONE POPULATION, the same `roomMembership` the name check refuses from, so an away
// member is named and the preview never says "free" for a name the join then refuses.
import { test, expect, afterEach } from 'bun:test';
import { routeEvent } from '../../../server/http/route-event';
import { GET } from '$routes/api/join/[code]/+server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { assertNameFree, NameTakenError } from '$lib/server/singers/join';
import { PREVIEW_PER_MINUTE } from '$lib/server/singers/join-request';
import { migratedDb } from '$lib/server/db/test-db';
import type { JoinPreview } from '$lib/contract/join';

const APP_KEY = Symbol.for('encore.app');
const NOW = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(1);
	const other = rooms.create(2);
	const singers = new SingerRepository(db);
	const presence = new PresenceTracker();
	const settings = new SettingsRepository(db);
	const clock = { now: NOW };
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers,
		presence,
		nights: { closedAt: () => null },
		settings,
		people: new PeopleRepository(db),
		state: new AuthoritativeState(),
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { room, other, singers, presence, settings, clock, app };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	delete process.env.ENCORE_MAX_PHONES;
});

let nextAddress = 0;
function call(code: string, cookies: Record<string, string> = {}, address = `10.0.0.${++nextAddress}`) {
	const url = new URL(`http://x/api/join/${encodeURIComponent(code)}`);
	return GET(
		routeEvent({
			url,
			params: { code },
			request: new Request(url),
			cookies: { get: (n: string) => cookies[n], set: () => {} },
			getClientAddress: () => address
		}) as never
	);
}
const data = async (r: Response) => ((await r.json()) as { data: JoinPreview }).data;

test('the people are online AND of THIS room; slots name their first holder, and a free one is suggested', async () => {
	const { room, other, singers, presence } = installApp();
	const maya = singers.create('Maya', 1, 1, room.id);
	const dana = singers.create('Dana', 2, 2, room.id);
	singers.create('Gone', 3, 3, room.id); // never connected: not in the room
	const elsewhere = singers.create('Elsewhere', 4, 4, other.id);
	for (const s of [maya, dana, elsewhere]) presence.connect(s.id);

	const res = await call(room.code);
	expect(res.status).toBe(200);
	expect(res.headers.get('cache-control')).toBe('private, no-store');
	const p = await data(res);
	expect(p).toEqual({
		party: '',
		here: 2,
		names: ['Maya', 'Dana'],
		taken: { 1: 'Maya', 2: 'Dana' },
		suggestedSlot: 3,
		full: false,
		cap: 20
	});
});

test('D-33 (#2326): a party at its cap previews `full` and the cap, so S-11 shows before Join; a phone already in it is not refused', async () => {
	const { room, singers, presence } = installApp();
	process.env.ENCORE_MAX_PHONES = '2';
	const maya = singers.create('Maya', 1, 1, room.id);
	const dana = singers.create('Dana', 2, 2, room.id);
	presence.connect(maya.id);
	expect(await data(await call(room.code))).toMatchObject({ full: false, cap: 2 });
	presence.connect(dana.id);
	// A new phone: the party is full, and it is told the cap.
	expect(await data(await call(room.code))).toMatchObject({ full: true, cap: 2 });
	// Maya's own phone already holds a spot, so it is never shown as shut out.
	expect(await data(await call(room.code, { [SESSION_COOKIE]: maya.sessionToken }))).toMatchObject({
		full: false,
		cap: 2
	});
});

test('an away singer is named (the join refuses their name), and not counted as here', async () => {
	const { room, singers, presence, app } = installApp();
	const maya = singers.create('Maya', 1, 1, room.id);
	presence.connect(maya.id);
	presence.disconnect(maya.id, NOW);
	const p = await data(await call(room.code));
	expect(p.names).toEqual(['Maya']);
	expect(p.here).toBe(0);
	expect(() => assertNameFree(app as never, room.id, 'Maya')).toThrow(NameTakenError);
});

test("`you` comes from this phone's cookies only: its singer here, or its kept person; never from the request", async () => {
	const { room, singers, presence, app } = installApp();
	const maya = singers.create('Maya', 4, 1, room.id);
	presence.connect(maya.id);
	// A stranger sees no `you`, whatever name they might type.
	expect((await data(await call(room.code))).you).toBeUndefined();
	// Maya's own phone: her singer cookie names her, and she is not counted in `here`.
	const mine = await data(await call(room.code, { [SESSION_COOKIE]: maya.sessionToken }));
	expect(mine.you).toEqual({ name: 'Maya', slot: 4 });
	expect(mine.here).toBe(0);
	// A kept phone: its device cookie names the person.
	const { person, token } = app.people.create('Theo', 7, NOW);
	const kept = await data(await call(room.code, { encore_device: token }));
	expect(kept.you).toEqual({ name: person.displayName, slot: 7 });
});

test('the singer on stage gives the live line its first name', async () => {
	const { room, singers, presence, app } = installApp();
	const maya = singers.create('Maya Lin', 1, 1, room.id);
	presence.connect(maya.id);
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 'q1', mediaId: 'm1', singerId: maya.id, status: 'queued', rotationSeq: -1, addedAt: 1 }
	});
	app.state.applyQueueOp({ op: 'status', id: 'q1', status: 'playing' });
	app.state.setPlayback({ currentEntryId: 'q1', isPlaying: true, positionSec: 3 });
	expect((await data(await call(room.code))).now).toEqual({ firstName: 'Maya' });
});

test('400 for a malformed code, 404 for no room, 410 code_expired for a rotated-away one; codes are normalised', async () => {
	const { room, app } = installApp();
	expect((await call('ABC')).status).toBe(400);
	const missing = await call('ZZZZZZ');
	expect(missing.status).toBe(404);
	expect(await missing.json()).toEqual({ ok: false, code: 'not_found', retryable: false });
	expect((await call(room.code.toLowerCase())).status).toBe(200);
	const old = room.code;
	app.rooms.rotateCode(room.id, NOW);
	const expired = await call(old);
	expect(expired.status).toBe(410);
	expect(await expired.json()).toEqual({ ok: false, code: 'code_expired', retryable: false });
});

test('#5302: while End the night waits out its Undo, the preview is 410 room_ended, so G-02 shows before Join', async () => {
	const { room, app } = installApp();
	// Ended 10 s ago, inside the Undo window (read once, on the first call).
	app.rooms.setEndedAt(room.id, NOW - 10_000);
	const ended = await call(room.code);
	expect(ended.status).toBe(410);
	expect(await ended.json()).toEqual({ ok: false, code: 'room_ended', retryable: false });
});

test(`30 previews a minute per address: the ${PREVIEW_PER_MINUTE + 1}th is 429 rate_limited; another address is unaffected`, async () => {
	const { room } = installApp();
	for (let i = 0; i < PREVIEW_PER_MINUTE; i++) expect((await call(room.code, {}, '10.9.9.9')).status).toBe(200);
	const limited = await call(room.code, {}, '10.9.9.9');
	expect(limited.status).toBe(429);
	expect(await limited.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
	expect((await call(room.code, {}, '10.9.9.10')).status).toBe(200);
});

test('#5036: a malformed code spends a preview like any other, so the bucket meters every guess', async () => {
	const { room } = installApp();
	for (let i = 0; i < PREVIEW_PER_MINUTE; i++) {
		const bad = await call('ABC', {}, '10.9.8.8');
		expect(bad.status).toBe(400);
		expect(await bad.json()).toEqual({ ok: false, code: 'bad_request', retryable: false });
	}
	expect((await call(room.code, {}, '10.9.8.8')).status).toBe(429);
});
