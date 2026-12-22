// ENC-API-134 (D-34, G-30): PATCH /api/me through the real handler. `MePatch` in, `ApiOk<MeView>` out; your own name
// and slot only, the name counted in UTF-16 code units, a taken name a 409 with its field, and one room re-read.
import { test, expect, afterEach } from 'bun:test';
import { PATCH } from '$routes/api/me/+server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { NAME_MAX, type ApiError, type ApiOk, type MeView, type ServerEvent } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const NOW = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

/** Maya holds slot 1 and Sam slot 5, both connected, so both are in the room. */
function room() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const active = rooms.ensureActive(1);
	const singers = new SingerRepository(db);
	const people = new PeopleRepository(db);
	const presence = new PresenceTracker();
	const published: ServerEvent[] = [];
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		db,
		rooms,
		activeRoomId: active.id,
		nights: { closedAt: () => null },
		singers,
		people,
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-test'),
		presence,
		state: new AuthoritativeState(),
		settings: new SettingsRepository(db),
		mediaById: new Map(),
		workerHub: { canMake: () => true, canFetch: () => true, canShift: () => false },
		now: () => NOW,
		publish: (e: ServerEvent) => published.push(e)
	};
	const maya = singers.create('Maya', 1, NOW, active.id);
	const sam = singers.create('Sam', 5, NOW, active.id);
	presence.connect(maya.id);
	presence.connect(sam.id);
	return { maya, sam, singers, rooms, people, published };
}

function patchMe(token: string | undefined, body: unknown, jar: Record<string, string> = {}) {
	const url = new URL('http://x/api/me');
	const request = new Request(url, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json', host: 'x' },
		body: typeof body === 'string' ? body : JSON.stringify(body)
	});
	return PATCH(
		routeEvent({
			request,
			cookies: { get: (name: string) => jar[name] ?? token, set: () => {}, delete: () => {} },
			url
		}) as never
	);
}
async function answer(res: Response) {
	return { status: res.status, body: (await res.json()) as ApiOk<MeView> | ApiError };
}
const code = async (res: Response) => {
	const { status, body } = await answer(res);
	return [status, body.ok ? 'ok' : body.code];
};

test('D-34: a rename answers your MeView, trimmed, and re-reads the room once (person.upsert and me.patch ride the diff)', async () => {
	const { sam, singers, published } = room();
	const { status, body } = await answer(await patchMe(sam.sessionToken, { name: '  Sammy  ', slot: 7 }));
	expect(status).toBe(200);
	const me = (body as ApiOk<MeView>).data;
	expect(me).toMatchObject({ singerId: sam.id, name: 'Sammy', slot: 7, kept: false, hasLogin: false });
	expect(singers.byId(sam.id)).toMatchObject({ displayName: 'Sammy', slot: 7 });
	// One room `queue:sync`: the new clients get the deltas from it, the old stores their roster. No `singer:updated`.
	expect(published.map((e) => e.type)).toEqual(['queue:sync']);
	const sync = published[0] as Extract<ServerEvent, { type: 'queue:sync' }>;
	expect(sync.singers?.find((s) => s.id === sam.id)).toMatchObject({ displayName: 'Sammy', slot: 7 });
});

test("#4631: a session from another room is not joined here: 401, and that singer's row is not renamed", async () => {
	const { singers, rooms, published } = room();
	const old = singers.create('Theo', 2, NOW, rooms.create(NOW).id);
	expect(await code(await patchMe(old.sessionToken, { name: 'Theodore' }))).toEqual([401, 'not_joined']);
	expect(singers.byId(old.id)?.displayName).toBe('Theo');
	expect(published).toEqual([]);
});

test('D-34: neither field, or the same name and slot, is a 200 no-op with nothing published', async () => {
	const { sam, published } = room();
	for (const body of [{}, { name: 'Sam' }, { slot: 5 }])
		expect(await code(await patchMe(sam.sessionToken, body))).toEqual([200, 'ok']);
	expect(published).toEqual([]);
});

test('#3821: a body that is not JSON, or not an object, is 400 rather than a "saved" no-op', async () => {
	const { sam, singers, published } = room();
	for (const raw of ['{"name": "Sammy"', '["Sammy"]', 'null'])
		expect([raw, ...(await code(await patchMe(sam.sessionToken, raw)))]).toEqual([raw, 400, 'bad_request']);
	expect(singers.byId(sam.id)?.displayName).toBe('Sam');
	expect(published).toEqual([]);
});

test('D-34: the name is measured in UTF-16 code units, 1 to NAME_MAX after trimming', async () => {
	const { sam } = room();
	expect(await code(await patchMe(sam.sessionToken, { name: 'x'.repeat(NAME_MAX) }))).toEqual([200, 'ok']);
	expect(await code(await patchMe(sam.sessionToken, { name: 'y'.repeat(NAME_MAX + 1) }))).toEqual([400, 'bad_request']);
	// 8 microphones are 8 characters but 16 code units: at the limit. A 9th is over it, as the input's maxlength counts.
	expect(await code(await patchMe(sam.sessionToken, { name: '🎤'.repeat(8) }))).toEqual([200, 'ok']);
	expect(await code(await patchMe(sam.sessionToken, { name: '🎤'.repeat(9) }))).toEqual([400, 'bad_request']);
	expect(await code(await patchMe(sam.sessionToken, { name: '   ' }))).toEqual([400, 'bad_request']);
});

test('D-34: a slot must be 1 to 10, and any slot may be chosen even when someone holds it (R9)', async () => {
	const { maya, sam } = room();
	for (const slot of [0, 11, 2.5, '3'])
		expect(await code(await patchMe(sam.sessionToken, { slot }))).toEqual([400, 'bad_request']);
	const { body } = await answer(await patchMe(sam.sessionToken, { slot: maya.slot }));
	expect((body as ApiOk<MeView>).data.slot).toBe(maya.slot);
});

test('D-34: a name someone here holds is 409 duplicate with its field; your own name in new capitals is not', async () => {
	const { sam } = room();
	const { status, body } = await answer(await patchMe(sam.sessionToken, { name: ' maya ' }));
	expect(status).toBe(409);
	expect(body).toEqual({ ok: false, code: 'duplicate', retryable: false, detail: { field: 'name', name: 'maya' } });
	expect(await code(await patchMe(sam.sessionToken, { name: 'SAM' }))).toEqual([200, 'ok']);
});

test('#3937 review: a rename to a lookalike of a name here is 409; filler-only is 400; C1 controls are not stored', async () => {
	const { sam, singers } = room();
	const lookalikes = {
		'variation selector 16': 'Maya\u{fe0f}',
		'combining grapheme joiner': 'Ma\u{34f}ya',
		'Hangul filler': 'Maya\u{3164}',
		'braille blank': 'Maya\u{2800}',
		fullwidth: '\u{ff2d}aya',
		'math bold': '\u{1d40c}aya'
	};
	for (const [what, name] of Object.entries(lookalikes))
		expect(await code(await patchMe(sam.sessionToken, { name })), what).toEqual([409, 'duplicate']);
	for (const name of ['\u{3164}', '\u{2800}\u{2800}', '\u{fe0f}'])
		expect(await code(await patchMe(sam.sessionToken, { name })), JSON.stringify(name)).toEqual([400, 'bad_request']);
	expect(await code(await patchMe(sam.sessionToken, { name: 'Sa\u0085m\u009bmy' }))).toEqual([200, 'ok']);
	expect(singers.byId(sam.id)?.displayName).toBe('Sammy');
});

test('D-34: not joined is 401 not_joined; a malformed body is 400 bad_request', async () => {
	const { sam } = room();
	expect(await code(await patchMe(undefined, { name: 'X' }))).toEqual([401, 'not_joined']);
	expect(await code(await patchMe(sam.sessionToken, { name: 7 }))).toEqual([400, 'bad_request']);
});

test('D-34: a kept person carries the rename to the next night', async () => {
	const { sam, singers, people } = room();
	const { person } = people.create('Jo', 2, NOW);
	const kept = singers.create('Jo', 2, NOW, singers.byId(sam.id)!.roomId, person.id);
	expect(await code(await patchMe(kept.sessionToken, { name: 'Joanne', slot: 9 }))).toEqual([200, 'ok']);
	expect(people.byId(person.id)).toMatchObject({ displayName: 'Joanne', slot: 9 });
});

test('D-34 (#2456 review): a colour-only change never re-checks the stored name, even one over NAME_MAX', async () => {
	const { sam, singers } = room();
	// A name from before the limit (a kept person's), stored as it was.
	const old = singers.create('v'.repeat(NAME_MAX + 6), 3, NOW, singers.byId(sam.id)!.roomId);
	const { status, body } = await answer(await patchMe(old.sessionToken, { slot: 8 }));
	expect(status).toBe(200);
	expect((body as ApiOk<MeView>).data).toMatchObject({ name: 'v'.repeat(NAME_MAX + 6), slot: 8 });
	// Sending that same name back is a new name, and it is held to the limit.
	expect(await code(await patchMe(old.sessionToken, { name: 'v'.repeat(NAME_MAX + 6) }))).toEqual([400, 'bad_request']);
});

test("#5274, #5577: isAdmin is the request caller's admin key, never a client claim", async () => {
	const { sam } = room();
	const app = (globalThis as Record<PropertyKey, unknown>)[APP_KEY] as { hostKey: HostKey };
	const key = app.hostKey.open(NOW);
	const me = async (jar: Record<string, string>) =>
		((await answer(await patchMe(sam.sessionToken, { isAdmin: true }, jar))).body as ApiOk<MeView>).data.isAdmin;
	expect(await me({})).toBe(false);
	expect(await me({ [ADMIN_COOKIE]: key })).toBe(true);
});

test('D-34: 10 writes a minute per singer; the 11th is 429 rate_limited with Retry-After', async () => {
	const { sam } = room();
	for (let i = 0; i < 10; i++) expect((await patchMe(sam.sessionToken, { slot: (i % 10) + 1 })).status).toBe(200);
	const limited = await patchMe(sam.sessionToken, { slot: 2 });
	expect(limited.status).toBe(429);
	expect(limited.headers.get('retry-after')).toBe('6');
	expect(await limited.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
});
