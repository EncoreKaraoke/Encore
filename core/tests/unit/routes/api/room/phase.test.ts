// D-22 contract tests: PUT /api/room/phase and POST /api/room/phase/pending/{answer}, through the real routes, the
// real RoomRepository, the real room gate and the real phase engine. ENC-API-065 (#1926).
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { createPhases, PROMPT_MS, type PhaseStep } from '$lib/server/realtime/phases';
import { PUT as putPhase } from '$routes/api/room/phase/+server';
import { POST as answer } from '$routes/api/room/phase/pending/[answer]/+server';
import type { PersonRef } from '$lib/contract/roles';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const activeRoomId = rooms.create(T0).id;
	const clock = { now: T0, song: false };
	const steps: { step: PhaseStep; by?: PersonRef }[] = [];
	const app = {
		db,
		rooms,
		activeRoomId,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		phases: createPhases({
			now: () => clock.now,
			localMinutes: () => 23 * 60,
			stage: () => ({ on: clock.song, endsAt: clock.now + 60_000 }),
			host: () => rooms.host(activeRoomId)?.by ?? null,
			load: () => rooms.phase(activeRoomId),
			save: (patch) => rooms.setPhase(activeRoomId, patch)
		}),
		outbox: {
			...quietOutbox(),
			phaseChanged: (step: PhaseStep, by?: PersonRef) => void steps.push({ step, by })
		},
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, clock, steps };
}
type App = ReturnType<typeof installApp>['app'];

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set: () => {}, delete: () => {} });
function joined(app: App, name: string) {
	const s = app.singers.create(name, 1, T0, app.activeRoomId, null);
	return { id: s.id, cookies: jar({ [SESSION_COOKIE]: s.sessionToken }) };
}
const put = (cookies: unknown, body: unknown) =>
	putPhase(
		routeEvent({
			cookies,
			request: new Request('http://192.168.1.20:3000/api/room/phase', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			})
		}) as never
	);
const post = (cookies: unknown, a: string) =>
	answer(
		routeEvent({
			cookies,
			params: { answer: a },
			request: new Request(`http://192.168.1.20:3000/api/room/phase/pending/${a}`, { method: 'POST' })
		}) as never
	);

test('PUT a phase switches it now, turns auto off, persists, and says who did it', async () => {
	const { app, steps } = installApp();
	const maya = joined(app, 'Maya');
	const res = await put(maya.cookies, { phase: 'late' });
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: { phase: 'late', mode: 'manual', lastCall: false } });
	expect(app.rooms.phase(app.activeRoomId)).toEqual({ phase: 'late', mode: 'manual', lastCall: false, since: T0 });
	expect(steps).toEqual([{ step: { changed: true, switched: 'late' }, by: { singerId: maya.id } }]);
});

test('PUT a phase during a song holds the pick until the song ends', async () => {
	const { app, clock } = installApp();
	const maya = joined(app, 'Maya');
	clock.song = true;
	const body = await (await put(maya.cookies, { phase: 'late' })).json();
	expect(body.data).toMatchObject({ phase: 'warmup', mode: 'manual', pending: { to: 'late' } });
	expect(app.rooms.phase(app.activeRoomId).phase).toBe('warmup');
	// DL-BLD-67: the answer never names whom the prompt asks; that is the asked person's own MeView.phasePrompt.
	expect(Object.keys(body.data.pending).sort()).toEqual(['askedAt', 'switchesAt', 'to']);
	expect(app.phases.askedOf()).toEqual({ singerId: maya.id });
});

test('DL-BLD-66: a new room starts at warm-up', () => {
	const { app } = installApp();
	expect(app.rooms.phase(app.activeRoomId)).toMatchObject({ phase: 'warmup', mode: 'auto' });
});

test('PUT mode and lastCall; a wrong value or an empty body is bad_request; not joined is 401', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	expect((await (await put(maya.cookies, { mode: 'manual', lastCall: true })).json()).data).toEqual({
		phase: 'warmup',
		mode: 'manual',
		lastCall: true
	});
	const holds = [
		{ hold: true },
		{ mode: 'manual', hold: true },
		{ mode: 'auto', hold: 1 },
		{ phase: 'late', hold: true }
	];
	for (const bad of [{ phase: 'party' }, { mode: 'on' }, { lastCall: 'yes' }, {}, ...holds])
		expect((await put(maya.cookies, bad)).status).toBe(400);
	expect((await put(jar({}), { phase: 'late' })).status).toBe(401);
});

test('#5455: an Undo puts the phase and held Auto back in one step, or changes neither', async () => {
	const { app, steps } = installApp();
	const maya = joined(app, 'Maya');
	app.rooms.setPhase(app.activeRoomId, { phase: 'peak' });
	const before = app.rooms.phase(app.activeRoomId);
	expect((await put(maya.cookies, { phase: 'party', mode: 'auto', hold: true })).status).toBe(400);
	expect((await put(maya.cookies, { phase: 'warmup', mode: 'manual', hold: true })).status).toBe(400);
	expect(app.rooms.phase(app.activeRoomId)).toEqual(before);
	const res = await put(maya.cookies, { phase: 'warmup', mode: 'auto', hold: true });
	expect((await res.json()).data).toMatchObject({ phase: 'warmup', mode: 'auto', heldUntil: expect.any(String) });
	expect(app.rooms.phase(app.activeRoomId)).toMatchObject({ phase: 'warmup', mode: 'auto' });
	expect(steps).toEqual([{ step: { changed: true, switched: 'warmup' }, by: { singerId: maya.id } }]);
});

test('a host who locked phases: anyone else gets 403 locked', async () => {
	const { app } = installApp();
	const host = joined(app, 'Host');
	const maya = joined(app, 'Maya');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	app.rooms.setHostLocks(app.activeRoomId, ['phases']);
	const res = await put(maya.cookies, { phase: 'late' });
	expect(res.status).toBe(403);
	expect(await res.json()).toEqual({ ok: false, code: 'locked', retryable: false, detail: { host: host.id } });
	expect((await put(host.cookies, { phase: 'late' })).status).toBe(200);
});

test('POST not-yet: the asked person holds the prompt 20 min, even with phases locked to them', async () => {
	const { app } = installApp();
	const host = joined(app, 'Host');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	app.rooms.setHostLocks(app.activeRoomId, ['phases']);
	app.rooms.setPhase(app.activeRoomId, { phase: 'warmup' });
	expect(app.phases.tick().prompt?.askedOf).toEqual({ singerId: host.id });
	const res = await post(host.cookies, 'not-yet');
	expect(res.status).toBe(200);
	const data = (await res.json()).data;
	expect(data).toEqual({
		phase: 'warmup',
		mode: 'auto',
		lastCall: false,
		heldUntil: new Date(T0 + 20 * 60_000).toISOString()
	});
});

test('POST answers: someone else needs canRoom(phases); nothing pending is 409 stale; a bad answer is 400', async () => {
	const { app, clock } = installApp();
	const host = joined(app, 'Host');
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	app.rooms.setPhase(app.activeRoomId, { phase: 'warmup' });
	expect((await post(maya.cookies, 'not-yet')).status).toBe(409);
	app.phases.tick();
	expect((await post(maya.cookies, 'later')).status).toBe(400);
	// Unlocked, so another guest may answer: `switch` switches now.
	expect((await (await post(maya.cookies, 'switch')).json()).data.phase).toBe('peak');
	app.rooms.setPhase(app.activeRoomId, { phase: 'warmup' });
	app.rooms.setHostLocks(app.activeRoomId, ['phases']);
	clock.now += PROMPT_MS;
	app.phases.tick();
	expect((await post(ana.cookies, 'not-yet')).status).toBe(403);
});

test('#5036: with nothing pending, a locked guest is 409 stale too, as documented, not the lock', async () => {
	const { app } = installApp();
	const host = joined(app, 'Host');
	const ana = joined(app, 'Ana');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	app.rooms.setHostLocks(app.activeRoomId, ['phases']);
	const res = await post(ana.cookies, 'switch');
	expect(res.status).toBe(409);
	expect((await res.json()).code).toBe('stale');
});
