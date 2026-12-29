// Saved accounts (proposal 30 v2, PR 2): one test per security rule in docs/SERVER.md#saved-accounts.
import { test, expect, afterEach, setDefaultTimeout, spyOn } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE, DEVICE_IDLE_MS, PeopleRepository } from '$lib/server/people/repository';
import { pruneIdlePeople } from '$lib/server/people/keep';
import { COMMON_PASSWORDS } from '$lib/server/people/common-passwords';
import {
	afterFailure,
	BUCKET_REFILL_MS,
	BUCKET_SIZE,
	LOCK_FIRST_MS,
	LOCK_MAX_MS,
	logIn,
	warmDummyHash
} from '$lib/server/people/accounts';
import { RoomRepository } from '$lib/server/rooms/repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { createSigner } from '$lib/server/signed-token';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { personDevices, personLogins } from '$lib/server/db/schema';
import { POST as keepPost } from '$routes/api/me/keep/+server';
import { POST as loginPost } from '$routes/api/account/login/+server';
import { DELETE as logoutDelete } from '$routes/api/me/session/+server';
import { GET as preview } from '$routes/api/join/[code]/+server';
import type { JoinPreview } from '$lib/contract/join';
import type { ApiError, ApiOk, MeView, ServerEvent } from '$lib/contract';
import { PUT as passwordPut } from '$routes/api/me/password/+server';
import { accountOf, accountsOf } from '$lib/server/singers/me';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const PASSWORD = 'moon river 77';

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-test'),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog: new SearchLog(db),
		lyricsReports: new LyricsReports(db),
		signer: createSigner(),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		mediaById: new Map(),
		workerHub: { canMake: () => true, canFetch: () => true, canShift: () => true },
		published: [] as ServerEvent[],
		publish: (e: ServerEvent) => void app.published.push(e),
		outbox: quietOutbox(),
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, room };
}
type App = ReturnType<typeof installApp>['app'];

// Each login and password change is an argon2id hash behind a gate of 2 shared by the whole run. Under the full
// suite's load a test could outlast Bun's 5 s default; the afterEach then pulled its app away, and its late answers
// read `not_joined` in the next tests (#6261).
setDefaultTimeout(30_000);

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	delete process.env.ENCORE_PUBLIC_ORIGIN;
});

function phone(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	const sets: { name: string; value: string; opts: Record<string, unknown> }[] = [];
	return {
		values,
		sets,
		cookies: {
			get: (n: string) => values.get(n),
			set: (name: string, value: string, opts: Record<string, unknown>) => {
				sets.push({ name, value, opts });
				values.set(name, value);
			},
			delete: (n: string) => void values.delete(n)
		}
	};
}
type Phone = ReturnType<typeof phone>;

function event(path: string, method: string, p: Phone, body?: unknown, address = '192.168.1.50') {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({
		request,
		url,
		cookies: p.cookies,
		route: { id: path },
		getClientAddress: () => address
	}) as never;
}

/** `GET /api/join/{code}` as this phone sees it (D-33). */
async function previewOf(code: string, p: Phone): Promise<JoinPreview> {
	const ev = event(`/api/join/${code}`, 'GET', p) as unknown as Record<string, unknown>;
	return ((await (await preview({ ...ev, params: { code } } as never)).json()) as { data: JoinPreview }).data;
}

/** A guest who sang and tapped Keep me: tonight's singer cookie and the device cookie. */
async function keptTheo(app: App) {
	const s = app.singers.create('Theo', 1, app.now(), app.activeRoomId);
	app.singers.markSang(s.id, app.now());
	const p = phone({ [SESSION_COOKIE]: s.sessionToken });
	expect((await keepPost(event('/api/me/keep', 'POST', p))).status).toBe(200);
	return p;
}

async function withLogin(app: App, username = 'theo') {
	const p = await keptTheo(app);
	const res = await passwordPut(event('/api/me/password', 'PUT', p, { username, password: PASSWORD }));
	expect(res.status).toBe(200);
	return p;
}

const login = (body: unknown, p = phone(), address?: string) =>
	loginPost(event('/api/account/login', 'POST', p, body, address));

// First in the file, so no earlier login has made the dummy hash: this is the fresh start core boots into.
test('the dummy hash is made at boot: the first unknown-username login runs one verify and no hash', async () => {
	installApp();
	await warmDummyHash();
	const hash = spyOn(Bun.password, 'hash');
	const verify = spyOn(Bun.password, 'verify');
	try {
		expect((await login({ username: 'nobody', password: PASSWORD })).status).toBe(401);
		expect(hash).not.toHaveBeenCalled();
		expect(verify).toHaveBeenCalledTimes(1);
	} finally {
		hash.mockRestore();
		verify.mockRestore();
	}
});

test('the password is stored as argon2id at m=19 MiB, t=2, p=1, never as itself', async () => {
	const { app } = installApp();
	await withLogin(app);
	const [row] = app.db.select().from(personLogins).all();
	expect(row!.passwordHash).toStartWith('$argon2id$v=19$m=19456,t=2,p=1$');
	expect(row!.passwordHash).not.toContain(PASSWORD);
	expect(await Bun.password.verify(PASSWORD, row!.passwordHash)).toBe(true);
});

test('usernames are stored lower-cased, so one differing only in case is a duplicate', async () => {
	const { app } = installApp();
	await withLogin(app, ' Theo_K ');
	expect(app.db.select().from(personLogins).all()[0]!.username).toBe('theo_k');

	const other = app.singers.create('Maya', 2, app.now(), app.activeRoomId);
	app.singers.markSang(other.id, app.now());
	const maya = phone({ [SESSION_COOKIE]: other.sessionToken });
	await keepPost(event('/api/me/keep', 'POST', maya));
	const taken = await passwordPut(event('/api/me/password', 'PUT', maya, { username: 'THEO_K', password: PASSWORD }));
	expect(taken.status).toBe(409);
	expect(app.db.select().from(personLogins).all()).toHaveLength(1);
});

test('passwords: 8 to 128 characters, not the username, not a common one', async () => {
	const { app } = installApp();
	const p = await keptTheo(app);
	// The bundled list's last entry, its one non-ASCII entry, and a party word, in any case.
	const listed = ['rolltide', 'Contraseña', 'KARAOKE1'];
	// 1,000 entries; 16 differ from another only by case (`Password`, `PASSWORD`), so 984 lower-cased.
	expect(COMMON_PASSWORDS.size).toBe(984);
	for (const password of ['short', 'x'.repeat(129), 'theo1234', 'password123', 'Qwertyuiop', 12345678, ...listed]) {
		const res = await passwordPut(event('/api/me/password', 'PUT', p, { username: 'theo1234', password }));
		expect(res.status).toBe(400);
	}
	expect(app.db.select().from(personLogins).all()).toEqual([]);
});

test('a login keeps the new phone with its own HttpOnly, Lax, hashed device cookie and says nothing secret', async () => {
	const { app, room } = installApp();
	await withLogin(app);
	const fresh = phone();
	const res = await login({ username: 'Theo', password: PASSWORD }, fresh);
	expect(res.status).toBe(200);
	// D-34: the display name and slot only; no ids, no counts, no history.
	expect(await res.json()).toEqual({ ok: true, data: { person: { name: 'Theo', slot: 1 } } });
	const cookie = fresh.sets.find((c) => c.name === DEVICE_COOKIE)!;
	expect(cookie.opts).toMatchObject({ httpOnly: true, sameSite: 'lax', secure: false, path: '/' });
	const rows = app.db.select().from(personDevices).all();
	expect(rows).toHaveLength(2);
	expect(rows.map((r) => r.tokenHash)).not.toContain(cookie.value);
	expect((await previewOf(room.code, fresh)).you).toEqual({ name: 'Theo', slot: 1 });
});

test('over HTTPS the login cookie is __Host- and Secure', async () => {
	process.env.ENCORE_PUBLIC_ORIGIN = 'https://karaoke.example';
	const { app } = installApp();
	await withLogin(app);
	const fresh = phone();
	expect((await login({ username: 'theo', password: PASSWORD }, fresh)).status).toBe(200);
	expect(fresh.sets.find((c) => c.name === DEVICE_COOKIE_SECURE)?.opts).toMatchObject({ secure: true, httpOnly: true });
});

test('logging in again on the same phone rotates its token instead of adding a row', async () => {
	const { app } = installApp();
	await withLogin(app);
	const fresh = phone();
	await login({ username: 'theo', password: PASSWORD }, fresh);
	const first = fresh.values.get(DEVICE_COOKIE);
	await login({ username: 'theo', password: PASSWORD }, fresh);
	expect(fresh.values.get(DEVICE_COOKIE)).not.toBe(first);
	expect(app.db.select().from(personDevices).all()).toHaveLength(2);
});

test('no enumeration (G-04-AT-08): an unknown username and a wrong password get byte-identical answers', async () => {
	const { app } = installApp();
	await withLogin(app);
	const unknown = await login({ username: 'nobody', password: PASSWORD });
	const wrong = await login({ username: 'theo', password: 'not the password' });
	const malformed = await login({ username: 'x', password: 7 });
	const bodies: string[] = [];
	for (const res of [unknown, wrong, malformed]) {
		expect(res.status).toBe(401);
		bodies.push(await res.text());
	}
	expect(JSON.parse(bodies[0]!)).toEqual({ ok: false, code: 'bad_login', retryable: false });
	expect(new Set(bodies).size).toBe(1);
});

test('no timing tell: every login runs exactly one password verify, known user or not', async () => {
	const { app } = installApp();
	await withLogin(app);
	const verify = spyOn(Bun.password, 'verify');
	try {
		for (const body of [
			{ username: 'nobody', password: PASSWORD },
			{ username: 'theo', password: 'not the password' },
			{ username: 'theo', password: PASSWORD },
			{ username: '', password: '' }
		]) {
			verify.mockClear();
			await login(body);
			expect(verify).toHaveBeenCalledTimes(1);
		}
	} finally {
		verify.mockRestore();
	}
});

test('lockout: five failures lock the account for a minute, even against the right password', async () => {
	const { app } = installApp();
	await withLogin(app);
	for (let i = 0; i < 5; i++) await login({ username: 'theo', password: `wrong ${i}` }, phone(), `10.0.0.${i}`);
	const locked = await login({ username: 'theo', password: PASSWORD }, phone(), '10.0.1.1');
	// D-34: a lock reads as the address bucket does: 429 rate_limited with Retry-After and no detail (R20). The
	// header is the time left on the lock (#2555), here all of its minute.
	expect(locked.status).toBe(429);
	expect(locked.headers.get('retry-after')).toBe(String(LOCK_FIRST_MS / 1000));
	expect(await locked.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	app.clock += LOCK_FIRST_MS;
	expect((await login({ username: 'theo', password: PASSWORD }, phone(), '10.0.1.2')).status).toBe(200);
	expect(app.db.select().from(personLogins).all()[0]).toMatchObject({ failedCount: 0, lockedUntil: null });
});

test('the lock doubles from 1 minute up to 15, and tries during a lock never stretch it', async () => {
	const t = 1_000;
	let s = { failed: 0, until: null as number | null };
	const locks: number[] = [];
	for (let i = 0; i < 10; i++) {
		s = afterFailure(s, t);
		if (s.until !== null) locks.push(s.until - t);
	}
	expect(locks).toEqual([1, 2, 4, 8, 15, 15].map((m) => m * 60_000));
	expect(Math.max(...locks)).toBe(LOCK_MAX_MS);

	const { app } = installApp();
	await withLogin(app);
	for (let i = 0; i < 5; i++) await login({ username: 'theo', password: 'nope' }, phone(), `10.0.0.${i}`);
	const before = app.db.select().from(personLogins).all()[0]!;
	await login({ username: 'theo', password: 'nope' }, phone(), '10.0.2.1');
	expect(app.db.select().from(personLogins).all()[0]).toMatchObject({
		failedCount: before.failedCount,
		lockedUntil: before.lockedUntil
	});
});

test('a parallel burst of wrong guesses strikes once per guess, so the right password inside it is still locked out', async () => {
	const { app } = installApp();
	await withLogin(app);
	// Ten wrong guesses and the right password, all in flight at once, each from its own address.
	const burst = [...Array(10).keys()].map((i) =>
		logIn(app as never, { username: 'theo', password: `wrong ${i}` }, `10.4.0.${i}`)
	);
	const right = logIn(app as never, { username: 'theo', password: PASSWORD }, '10.4.1.1');
	const results = await Promise.all([...burst, right]);
	// Locked by then: the lock's answer (429), not a verify's.
	expect(results.at(-1)).toMatchObject({ ok: false, status: 429 });
	// Five strikes lock it; the five during the lock don't stretch it.
	expect(app.db.select().from(personLogins).all()[0]).toMatchObject({
		failedCount: 5,
		lockedUntil: T0 + LOCK_FIRST_MS
	});
});

test('a parallel burst of wrong current passwords locks a password change the same way', async () => {
	const { app } = installApp();
	const p = await withLogin(app);
	const tries = [...Array(6).keys()].map((i) =>
		passwordPut(
			event(
				'/api/me/password',
				'PUT',
				p,
				{ username: 'theo', password: 'new song 2026', currentPassword: `wrong ${i}` },
				`10.5.0.${i}`
			)
		)
	);
	await Promise.all(tries);
	expect(app.db.select().from(personLogins).all()[0]).toMatchObject({ failedCount: 5 });
});

test('an unknown username locks like a real one, so the lock says nothing either', async () => {
	installApp();
	for (let i = 0; i < 5; i++) await login({ username: 'ghost', password: 'nope' }, phone(), `10.0.0.${i}`);
	const res = await login({ username: 'ghost', password: 'nope' }, phone(), '10.0.3.1');
	// The same 429 a real account's lock gives: the lock says nothing about whether the name exists.
	expect(res.status).toBe(429);
	expect(await res.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
});

test('#2555: a lock answers Retry-After with the time left on it, rounded up; a real and an unknown name alike', async () => {
	const { app } = installApp();
	await withLogin(app);
	for (let i = 0; i < 5; i++) {
		await login({ username: 'theo', password: 'nope' }, phone(), `10.6.0.${i}`);
		await login({ username: 'ghost', password: 'nope' }, phone(), `10.6.1.${i}`);
	}
	app.clock += 20_500;
	const real = await login({ username: 'theo', password: PASSWORD }, phone(), '10.6.2.1');
	const ghost = await login({ username: 'ghost', password: 'nope' }, phone(), '10.6.2.2');
	expect([real.status, ghost.status]).toEqual([429, 429]);
	expect(real.headers.get('retry-after')).toBe('40');
	expect(ghost.headers.get('retry-after')).toBe('40');
	expect(await real.text()).toBe(await ghost.text());
	// Waiting it out lets the right password in.
	app.clock += 40_000;
	expect((await login({ username: 'theo', password: PASSWORD }, phone(), '10.6.2.3')).status).toBe(200);
	// The address bucket's own 429 still says one refill.
	for (let i = 0; i < BUCKET_SIZE; i++) await login({ username: `b${i}xx`, password: 'nope' }, phone(), '10.6.3.1');
	const spent = await login({ username: 'theo', password: PASSWORD }, phone(), '10.6.3.1');
	expect(spent.status).toBe(429);
	expect(spent.headers.get('retry-after')).toBe(String(BUCKET_REFILL_MS / 1000));
});

test('rate limit: 10 tries per address across usernames, then 429, one back every 6 s', async () => {
	const { app } = installApp();
	for (let i = 0; i < BUCKET_SIZE; i++) {
		expect((await login({ username: `u${i}x`, password: 'nope' })).status).toBe(401);
	}
	const limited = await login({ username: 'another', password: 'nope' });
	expect(limited.status).toBe(429);
	expect((await login({ username: 'another', password: 'nope' }, phone(), '192.168.1.51')).status).toBe(401);
	app.clock += BUCKET_REFILL_MS;
	expect((await login({ username: 'another', password: 'nope' })).status).toBe(401);
	expect((await login({ username: 'another', password: 'nope' })).status).toBe(429);
});

test('at most two hashes run at once', async () => {
	const { app } = installApp();
	await withLogin(app);
	const real = Bun.password.verify.bind(Bun.password);
	let running = 0;
	let peak = 0;
	const verify = spyOn(Bun.password, 'verify').mockImplementation(async (pw, hash) => {
		peak = Math.max(peak, ++running);
		try {
			return await real(pw, hash);
		} finally {
			running--;
		}
	});
	try {
		await Promise.all(
			// Five usernames, since attempts on one username run in turn.
			[1, 2, 3, 4, 5].map((i) => login({ username: `ghost${i}`, password: `x${i}` }, phone(), `10.1.0.${i}`))
		);
	} finally {
		verify.mockRestore();
	}
	expect(peak).toBe(2);
});

test('changing the password needs the current one, then signs out every other phone and rotates this one', async () => {
	const { app } = installApp();
	const p = await withLogin(app);
	await login({ username: 'theo', password: PASSWORD });
	expect(app.db.select().from(personDevices).all()).toHaveLength(2);

	const change = (currentPassword: string) =>
		passwordPut(event('/api/me/password', 'PUT', p, { password: 'new song 2026', currentPassword }));
	expect((await change('wrong')).status).toBe(401);
	expect(app.db.select().from(personDevices).all()).toHaveLength(2);

	const before = p.values.get(DEVICE_COOKIE);
	expect((await change(PASSWORD)).status).toBe(200);
	expect(app.db.select().from(personDevices).all()).toHaveLength(1);
	expect(p.values.get(DEVICE_COOKIE)).not.toBe(before);
	expect((await login({ username: 'theo', password: PASSWORD }, phone(), '10.2.0.1')).status).toBe(401);
	expect((await login({ username: 'theo', password: 'new song 2026' }, phone(), '10.2.0.2')).status).toBe(200);
	expect(app.db.select().from(personLogins).all()[0]!.username).toBe('theo');
});

test('log out forgets this phone only; the account and its login stay', async () => {
	const { app, room } = installApp();
	const first = await withLogin(app);
	const fresh = phone();
	await login({ username: 'theo', password: PASSWORD }, fresh);
	// D-35: Log out is a kept phone's, joined tonight as that person.
	const personId = app.singers.bySessionToken(first.values.get(SESSION_COOKIE))!.personId!;
	const tonight = app.singers.create('Theo', 1, app.now(), app.activeRoomId, personId);
	fresh.values.set(SESSION_COOKIE, tonight.sessionToken);
	expect((await logoutDelete(event('/api/me/session', 'DELETE', fresh))).status).toBe(200);
	expect(fresh.values.has(DEVICE_COOKIE)).toBe(false);
	// The singer session stays: still in the room.
	expect(app.singers.bySessionToken(fresh.values.get(SESSION_COOKIE))?.id).toBe(tonight.id);
	expect(app.db.select().from(personDevices).all()).toHaveLength(1);
	expect((await previewOf(room.code, fresh)).you).toBeUndefined();
	expect((await login({ username: 'theo', password: PASSWORD }, fresh)).status).toBe(200);
});

test('a login on a phone kept for someone else replaces that keeping', async () => {
	const { app } = installApp();
	await withLogin(app);
	const s = app.singers.create('Maya', 2, app.now(), app.activeRoomId);
	app.singers.markSang(s.id, app.now());
	const maya = phone({ [SESSION_COOKIE]: s.sessionToken });
	await keepPost(event('/api/me/keep', 'POST', maya));
	expect(app.db.select().from(personDevices).all()).toHaveLength(2);
	expect((await login({ username: 'theo', password: PASSWORD }, maya)).status).toBe(200);
	const rows = app.db.select().from(personDevices).all();
	expect(rows).toHaveLength(2);
	expect(new Set(rows.map((r) => r.personId)).size).toBe(1);
});

test('the idle prune keeps a person with a login, and still forgets one without', async () => {
	const { app } = installApp();
	await withLogin(app);
	const s = app.singers.create('Maya', 2, app.now(), app.activeRoomId);
	app.singers.markSang(s.id, app.now());
	await keepPost(event('/api/me/keep', 'POST', phone({ [SESSION_COOKIE]: s.sessionToken })));
	app.clock += DEVICE_IDLE_MS + 1;
	pruneIdlePeople(app as never);
	expect(app.people.list().map((p) => p.displayName)).toEqual(['Theo']);
	expect(app.db.select().from(personDevices).all()).toEqual([]);
	app.clock += 1;
	expect((await login({ username: 'theo', password: PASSWORD }, phone(), '10.3.0.1')).status).toBe(200);
});

test('nothing secret reaches the logs', async () => {
	const lines: string[] = [];
	const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) =>
		spyOn(console, k).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')))
	);
	try {
		const { app } = installApp();
		const p = await withLogin(app, 'secretname');
		await login({ username: 'secretname', password: 'typo in it' });
		await login({ username: 'moon river 77', password: 'moon river 77' });
		await login({ username: 'secretname', password: PASSWORD });
		await passwordPut(event('/api/me/password', 'PUT', p, { password: 'x', currentPassword: PASSWORD }));
	} finally {
		for (const s of spies) s.mockRestore();
	}
	const all = lines.join('\n');
	for (const secret of [PASSWORD, 'typo in it', 'secretname']) expect(all).not.toContain(secret);
});

// ── D-34 PUT /api/me/password (G-32) ──────────────────────────────────────────────────────────────────────────────

const putPassword = (p: Phone, body: unknown, address?: string) =>
	passwordPut(event('/api/me/password', 'PUT', p, body, address));
async function answer(res: Response) {
	return { status: res.status, body: (await res.json()) as ApiOk<MeView> | ApiError };
}
const codeOf = async (res: Response) => {
	const { status, body } = await answer(res);
	return [status, body.ok ? 'ok' : body.code];
};

test('D-34: a first login needs a username and a password; it answers MeView with hasLogin and the username', async () => {
	const { app } = installApp();
	const p = await keptTheo(app);
	expect(await codeOf(await putPassword(p, { password: PASSWORD }))).toEqual([400, 'bad_request']);
	expect(await codeOf(await putPassword(p, { username: 'theo' }))).toEqual([400, 'bad_request']);
	const { status, body } = await answer(await putPassword(p, { username: ' Theo_1 ', password: PASSWORD }));
	expect(status).toBe(200);
	expect((body as ApiOk<MeView>).data).toMatchObject({ hasLogin: true, username: 'theo_1', kept: true });
	// The room re-reads once, so this person's phones get `me.patch { hasLogin, username }`.
	expect(app.published.map((e) => e.type)).toEqual(['queue:sync']);
	expect(
		(await loginPost(event('/api/account/login', 'POST', phone(), { username: 'theo_1', password: PASSWORD }))).status
	).toBe(200);
});

test('D-34: the username is 3-24 letters, numbers or _ after lower-casing; the password 8-128', async () => {
	const { app } = installApp();
	const p = await keptTheo(app);
	for (const username of ['ab', 'x'.repeat(25), 'theo.x', 'theo-x', 'the o'])
		expect(await codeOf(await putPassword(p, { username, password: PASSWORD })), username).toEqual([
			400,
			'bad_request'
		]);
	for (const password of ['short7!', 'p'.repeat(129)])
		expect(await codeOf(await putPassword(p, { username: 'theo', password }))).toEqual([400, 'bad_request']);
	expect(await codeOf(await putPassword(p, { username: 'theo', password: 7 }))).toEqual([400, 'bad_request']);
});

test('D-34: with a login, currentPassword is required; a wrong one is the same 401 bad_login as a log-in', async () => {
	const { app } = installApp();
	const p = await withLogin(app);
	expect(await codeOf(await putPassword(p, { password: 'a new song 2026' }))).toEqual([400, 'bad_request']);
	const wrong = await putPassword(p, { password: 'a new song 2026', currentPassword: 'not it' });
	expect(wrong.status).toBe(401);
	const failedLogin = await loginPost(
		event('/api/account/login', 'POST', phone(), { username: 'theo', password: 'x' })
	);
	expect(await wrong.text()).toBe(await failedLogin.text());
});

test('#2555: the 11th password write in a minute from one singer is 429 with Retry-After; one is back 6 s on', async () => {
	const { app } = installApp();
	const p = await keptTheo(app);
	// Each from its own address, so only the per-singer cap can refuse. Keep me was the first write (#5036).
	for (let i = 0; i < 9; i++)
		expect(await codeOf(await putPassword(p, { username: 'ab' }, `10.7.0.${i}`))).toEqual([400, 'bad_request']);
	const capped = await putPassword(p, { username: 'theo', password: PASSWORD }, '10.7.1.1');
	expect(capped.status).toBe(429);
	expect(capped.headers.get('retry-after')).toBe(String(BUCKET_REFILL_MS / 1000));
	expect(await capped.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	expect(app.db.select().from(personLogins).all()).toEqual([]);
	app.clock += BUCKET_REFILL_MS;
	expect((await putPassword(p, { username: 'theo', password: PASSWORD }, '10.7.1.2')).status).toBe(200);
});

test('#2555: a password change shares the log-in address bucket: once logins spend it, the change is 429 too', async () => {
	const { app } = installApp();
	const p = await withLogin(app);
	const address = '10.8.0.1';
	for (let i = 0; i < BUCKET_SIZE; i++) await login({ username: `s${i}xx`, password: 'nope' }, phone(), address);
	const spent = await putPassword(p, { password: 'a new song 2026', currentPassword: PASSWORD }, address);
	expect(spent.status).toBe(429);
	expect(spent.headers.get('retry-after')).toBe(String(BUCKET_REFILL_MS / 1000));
	// Not changed: the old password still logs in. Another address is unaffected.
	expect((await login({ username: 'theo', password: PASSWORD }, phone(), '10.8.0.2')).status).toBe(200);
	expect((await putPassword(p, { password: 'a new song 2026', currentPassword: PASSWORD }, '10.8.0.3')).status).toBe(
		200
	);
});

test('#2555: while the login is locked, a change with the right currentPassword is 401 bad_login and adds no strike', async () => {
	const { app } = installApp();
	const p = await withLogin(app);
	for (let i = 0; i < 5; i++) await login({ username: 'theo', password: 'nope' }, phone(), `10.9.0.${i}`);
	const before = app.db.select().from(personLogins).all()[0]!;
	expect(before).toMatchObject({ failedCount: 5, lockedUntil: T0 + LOCK_FIRST_MS });
	const change = await putPassword(p, { password: 'a new song 2026', currentPassword: PASSWORD }, '10.9.1.1');
	expect(await codeOf(change)).toEqual([401, 'bad_login']);
	const after = app.db.select().from(personLogins).all()[0]!;
	expect(after).toMatchObject({ failedCount: 5, lockedUntil: before.lockedUntil, passwordHash: before.passwordHash });
	// Once the lock is over, the same change goes through.
	app.clock += LOCK_FIRST_MS;
	expect((await putPassword(p, { password: 'a new song 2026', currentPassword: PASSWORD }, '10.9.1.2')).status).toBe(
		200
	);
});

test('D-34: a password change signs out the other phones and rotates this one; the new password logs in', async () => {
	const { app } = installApp();
	const p = await withLogin(app);
	const other = phone();
	expect(
		(await loginPost(event('/api/account/login', 'POST', other, { username: 'theo', password: PASSWORD }))).status
	).toBe(200);
	const before = p.values.get(DEVICE_COOKIE);
	const changed = await putPassword(p, { password: 'a new song 2026', currentPassword: PASSWORD });
	expect(changed.status).toBe(200);
	expect(p.values.get(DEVICE_COOKIE)).not.toBe(before);
	expect(app.db.select().from(personDevices).all()).toHaveLength(1);
	const relog = (password: string) =>
		loginPost(event('/api/account/login', 'POST', phone(), { username: 'theo', password }, '10.9.0.1'));
	expect((await relog('a new song 2026')).status).toBe(200);
});

test('D-34 (DL-BLD-42): a username-only change keeps the password and the other phones', async () => {
	const { app } = installApp();
	const p = await withLogin(app);
	const { status, body } = await answer(await putPassword(p, { username: 'theo_new', currentPassword: PASSWORD }));
	expect(status).toBe(200);
	expect((body as ApiOk<MeView>).data.username).toBe('theo_new');
	const relog = (username: string) =>
		loginPost(event('/api/account/login', 'POST', phone(), { username, password: PASSWORD }, '10.9.0.2'));
	expect((await relog('theo_new')).status).toBe(200);
	expect((await relog('theo')).status).toBe(401);
});

test('D-34 (DL-BLD-43): a username another login holds is 409 duplicate with its field', async () => {
	const { app } = installApp();
	await withLogin(app, 'maya');
	const s = app.singers.create('Jo', 2, app.now(), app.activeRoomId);
	const jo = phone({ [SESSION_COOKIE]: s.sessionToken });
	expect((await keepPost(event('/api/me/keep', 'POST', jo))).status).toBe(200);
	const { status, body } = await answer(await putPassword(jo, { username: 'MAYA', password: PASSWORD }));
	expect(status).toBe(409);
	expect(body).toEqual({ ok: false, code: 'duplicate', retryable: false, detail: { field: 'username' } });
});

test('D-34: not joined is 401 not_joined; a session not kept on this phone is 403 forbidden', async () => {
	const { app } = installApp();
	expect(await codeOf(await putPassword(phone(), { username: 'theo', password: PASSWORD }))).toEqual([
		401,
		'not_joined'
	]);
	const guest = app.singers.create('Ana', 3, app.now(), app.activeRoomId);
	const p = phone({ [SESSION_COOKIE]: guest.sessionToken });
	expect(await codeOf(await putPassword(p, { username: 'ana', password: PASSWORD }))).toEqual([403, 'forbidden']);
});

test('D-34: the socket `me` carries kept, hasLogin and username, so me.patch can flip them', async () => {
	const { app } = installApp();
	const p = await withLogin(app);
	const singerId = app.singers.bySessionToken(p.values.get(SESSION_COOKIE))!.id;
	expect(accountOf(app as never, singerId)).toMatchObject({ kept: true, hasLogin: true, username: 'theo' });
	const guest = app.singers.create('Ana', 3, app.now(), app.activeRoomId);
	expect(accountOf(app as never, guest.id)).toBeUndefined();
});

test("D-34: a broadcast's accountsOf reads every socket's singer in one query, and answers as accountOf does", async () => {
	const { app } = installApp();
	const p = app.singers.bySessionToken((await withLogin(app)).values.get(SESSION_COOKIE))!.id;
	const guest = app.singers.create('Ana', 3, app.now(), app.activeRoomId);
	const outside = app.singers.create('Bo', 4, app.now(), app.activeRoomId);
	let reads = 0;
	const personIds = app.singers.personIds.bind(app.singers);
	app.singers.personIds = (ids) => (reads++, personIds(ids));
	const account = accountsOf(app as never, () => [p, guest.id]);
	for (const id of [p, guest.id, p, guest.id]) expect(account(id)).toEqual(accountOf(app as never, id));
	// A singer none of the sockets is: read alone, the same answer.
	expect(account(outside.id)).toEqual(accountOf(app as never, outside.id));
	expect(reads).toBe(1);
});
