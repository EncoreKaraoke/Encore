// Saved accounts: an optional username and password on a kept person (proposal 30 v2). See
// docs/SERVER.md#saved-accounts. Nothing here logs: a password typed into the username field is the usual leak.

import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { EncoreApp } from '../app';
import { endOtherSessions } from './keep';
import type { Person } from './repository';
import { COMMON_PASSWORDS } from './common-passwords';
import { PASSWORD_MAX, PASSWORD_MIN, USERNAME_RE } from '../../contract/me';

/** OWASP's minimum argon2id setting; about 30 ms a verify on the reference host. The PHC string keeps them. */
export const ARGON2 = { algorithm: 'argon2id', memoryCost: 19_456, timeCost: 2 } as const;
// Today's logins may hold `.` and `-` (before DL-BLD-42), so log-in and the old sheet still read them; a username set
// through D-34's PUT /api/me/password is held to the contract's USERNAME_RE.
const USERNAME = /^[a-z0-9._-]{3,24}$/;
export const LOCK_AFTER = 5;
export const LOCK_FIRST_MS = 60_000;
export const LOCK_MAX_MS = 15 * 60_000;
/** Per client address, across every username: 10 tries, one back every 6 s. */
export const BUCKET_SIZE = 10;
export const BUCKET_REFILL_MS = 6_000;
const MAX_TRACKED = 4096;

export const WRONG = 'Wrong username or password.';
export const TOO_MANY = 'Too many tries. Wait a minute.';

/** The bundled 1,000, and the words a guest at an Encore party tries first. */
const OURS = ['karaoke1', 'karaoke123', 'karaoke!', 'encore123', 'encore2026', 'singalong', 'letmein123'];
const isCommon = (lower: string) => COMMON_PASSWORDS.has(lower) || OURS.includes(lower);

/** Lower-cased and checked, or null. Stored this way, so the unique index is case-insensitive. */
export function normalizeUsername(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const name = raw.trim().toLowerCase();
	return USERNAME.test(name) ? name : null;
}

/** Why this password can't be used, as guest copy, or null. NIST SP 800-63B: length and a blocklist, no mix rules. */
export function passwordProblem(password: unknown, username: string): string | null {
	if (typeof password !== 'string') return 'Pick a password.';
	const n = [...password].length;
	if (n < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
	if (n > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
	const lower = password.toLowerCase();
	if (lower === username || isCommon(lower)) return 'That password is too easy to guess.';
	return null;
}

/** At most `limit` hashes at once, so a burst of logins can't take the CPU from playback or the worker. */
class Gate {
	#running = 0;
	#waiting: (() => void)[] = [];
	constructor(private readonly limit: number) {}
	async run<T>(fn: () => Promise<T>): Promise<T> {
		if (this.#running >= this.limit) await new Promise<void>((go) => this.#waiting.push(go));
		this.#running++;
		try {
			return await fn();
		} finally {
			this.#running--;
			this.#waiting.shift()?.();
		}
	}
}
const hashing = new Gate(2);

export const hashPassword = (password: string): Promise<string> =>
	hashing.run(() => Bun.password.hash(password, ARGON2));

async function verifyPassword(password: string, hash: string): Promise<boolean> {
	try {
		return await hashing.run(() => Bun.password.verify(password, hash));
	} catch {
		return false;
	}
}

// Verified against when no login matches, so an unknown username costs the same time as a wrong password.
let dummy: Promise<string> | null = null;
const dummyHash = () => (dummy ??= hashPassword(randomBytes(24).toString('base64url')));
/** Made at boot, so the first unknown-username login doesn't pay an extra hash (#1620). */
export const warmDummyHash = (): Promise<unknown> => dummyHash().catch(() => (dummy = null));

export interface Strikes {
	failed: number;
	until: number | null;
}

/** One more failure: from the fifth on, a lock of 1 minute that doubles, at most 15. */
export function afterFailure(s: Strikes, now: number): Strikes {
	const failed = s.failed + 1;
	if (failed < LOCK_AFTER) return { failed, until: null };
	return { failed, until: now + Math.min(LOCK_FIRST_MS * 2 ** (failed - LOCK_AFTER), LOCK_MAX_MS) };
}

const lockedNow = (s: Strikes, now: number) => s.until !== null && now < s.until;

/** A per-address token bucket: `size` tries, one back every `refillMs`. The log-in guard's, and the join preview's
 *  (D-33, DL-BLD-35), so one address cannot flood either and others are unaffected. Bounded like every map here. */
export class AddressBucket {
	#buckets = new Map<string, { tokens: number; at: number }>();
	constructor(
		readonly size = BUCKET_SIZE,
		readonly refillMs = BUCKET_REFILL_MS
	) {}

	take(address: string, now: number): boolean {
		const b = this.#buckets.get(address);
		const refill = b ? Math.floor((now - b.at) / this.refillMs) : 0;
		const tokens = b ? Math.min(this.size, b.tokens + refill) : this.size;
		const at = b && tokens < this.size ? b.at + refill * this.refillMs : now;
		const ok = tokens >= 1;
		remember(this.#buckets, address, { tokens: ok ? tokens - 1 : tokens, at });
		return ok;
	}

	/** Whole seconds until this address has a try again (for `Retry-After`), at least 1. */
	retryAfter(address: string, now: number): number {
		const b = this.#buckets.get(address);
		if (!b) return 1;
		return Math.max(1, Math.ceil((b.at + this.refillMs - now) / 1000));
	}
}

/** In-memory state: the per-address buckets, and strikes on usernames that have no login, so they lock alike. */
export class LoginGuard {
	#bucket = new AddressBucket();
	#unknown = new Map<string, Strikes>();
	#queues = new Map<string, Promise<unknown>>();

	/**
	 * Run `fn` after every earlier attempt on the same username has finished. The strike count is read, the password
	 * verified and the count written as one step per username, so a parallel burst can't read the same count and
	 * overwrite each other's strikes (the #1612 review). Entries go once their queue drains.
	 */
	serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
		const run = (this.#queues.get(key) ?? Promise.resolve()).then(fn, fn);
		const tail = run.catch(() => undefined);
		this.#queues.set(key, tail);
		void tail.then(() => {
			if (this.#queues.get(key) === tail) this.#queues.delete(key);
		});
		return run;
	}

	take(address: string, now: number): boolean {
		return this.#bucket.take(address, now);
	}

	unknown(key: string): Strikes {
		return this.#unknown.get(key) ?? { failed: 0, until: null };
	}

	setUnknown(key: string, s: Strikes): void {
		remember(this.#unknown, key, s);
	}
}

/** Bounded: past MAX_TRACKED entries the oldest goes, so a flood of names or addresses can't grow memory. */
function remember<V>(map: Map<string, V>, key: string, value: V): void {
	map.delete(key);
	map.set(key, value);
	if (map.size > MAX_TRACKED) map.delete(map.keys().next().value!);
}

const guards = new WeakMap<EncoreApp, LoginGuard>();
export const loginGuard = (app: EncoreApp): LoginGuard => {
	let g = guards.get(app);
	if (!g) guards.set(app, (g = new LoginGuard()));
	return g;
};

/** `retryAfter`: whole seconds until a locked login takes a try again; absent for the address bucket's 429. */
export type Refusal = { ok: false; status: 400 | 401 | 409 | 429; error: string; retryAfter?: number };

const secondsLeft = (s: Strikes, now: number) => Math.max(1, Math.ceil((s.until! - now) / 1000));

/**
 * A login. Every failure answers WRONG with 401: an unknown username, a wrong password and a locked account read
 * the same, and each runs exactly one verify, so neither the body nor the time says which it was.
 */
export async function logIn(
	app: EncoreApp,
	input: { username: unknown; password: unknown },
	address: string
): Promise<{ ok: true; person: Person } | Refusal> {
	const guard = loginGuard(app);
	if (!guard.take(address, app.now())) return { ok: false, status: 429, error: TOO_MANY };
	const username = normalizeUsername(input.username);
	// Bounded before it reaches the hasher; anything longer can't be a saved password.
	const password =
		typeof input.password === 'string' && input.password && input.password.length <= 1024 ? input.password : null;
	const raw = String(input.username ?? '');
	const key = username ?? raw.slice(0, 64).toLowerCase();
	return guard.serial(key, async () => {
		// Read inside the queue, so each attempt sees the strikes of every attempt before it.
		const login = username ? app.people.loginByUsername(username) : null;
		const strikes: Strikes = login ? { failed: login.failedCount, until: login.lockedUntil } : guard.unknown(key);
		const verified = await verifyPassword(password ?? 'x', login?.passwordHash ?? (await dummyHash()));
		const now = app.now();
		const locked = lockedNow(strikes, now);
		if (login && password && verified && !locked) {
			if (login.failedCount || login.lockedUntil !== null) app.people.setLoginFailures(login.personId, 0, null);
			const person = app.people.byId(login.personId);
			if (person) return { ok: true as const, person };
		}
		// A locked account is not struck again, so guessing can't stretch the lock past its cap. D-34: a lock reads as
		// the address bucket does (429), and an unknown name locks the same way, so neither says whether it exists.
		// Its Retry-After is the time left on the lock (#2555); an unknown name's lock counts down the same way.
		if (locked)
			return { ok: false as const, status: 429 as const, error: TOO_MANY, retryAfter: secondsLeft(strikes, now) };
		const next = afterFailure(strikes, now);
		if (login) app.people.setLoginFailures(login.personId, next.failed, next.until);
		else guard.setUnknown(key, next);
		return { ok: false as const, status: 401 as const, error: WRONG };
	});
}

/**
 * Add a login to a kept person, or change it. A change proves the current password first, under the same lockout.
 * The caller proves the person (`keptCaller`) and signs out their other phones after a change.
 */
export async function saveLogin(
	app: EncoreApp,
	personId: string,
	input: { username: unknown; password: unknown; currentPassword?: unknown },
	address: string
): Promise<{ ok: true; username: string; changed: boolean } | Refusal> {
	if (!loginGuard(app).take(address, app.now())) return { ok: false, status: 429, error: TOO_MANY };
	const username = normalizeUsername(input.username);
	if (!username) return { ok: false, status: 400, error: 'Use 3 to 24 letters, digits, dots, dashes or underscores.' };
	const problem = passwordProblem(input.password, username);
	if (problem) return { ok: false, status: 400, error: problem };
	const existing = app.people.loginOf(personId);
	if (existing) {
		const given = input.currentPassword;
		const current = typeof given === 'string' && given && given.length <= 1024 ? given : 'x';
		// The same queue as a login on this username, so change attempts and logins strike one count in turn.
		const proved = await loginGuard(app).serial(existing.username, async () => {
			const row = app.people.loginOf(personId) ?? existing;
			const strikes = { failed: row.failedCount, until: row.lockedUntil };
			const verified = await verifyPassword(current, row.passwordHash);
			const now = app.now();
			if (!lockedNow(strikes, now) && verified) return true;
			const next = lockedNow(strikes, now) ? strikes : afterFailure(strikes, now);
			app.people.setLoginFailures(personId, next.failed, next.until);
			return false;
		});
		if (!proved) return { ok: false, status: 401, error: "That isn't your current password." };
	}
	const taken = () => {
		const holder = app.people.loginByUsername(username);
		return !!holder && holder.personId !== personId;
	};
	if (taken()) return { ok: false, status: 409, error: 'That username is taken.' };
	const hash = await hashPassword(input.password as string);
	// Checked again after the await: another phone may have claimed the name meanwhile, and the index would throw.
	if (taken()) return { ok: false, status: 409, error: 'That username is taken.' };
	app.people.setLogin(personId, username, hash, app.now());
	return { ok: true, username, changed: !!existing };
}

export type LoginChange =
	| { ok: true; username: string; passwordChanged: boolean }
	| { ok: false; code: 'bad_request' | 'bad_login' | 'duplicate' | 'rate_limited' };

/**
 * D-34 PUT /api/me/password: make the kept person's login, or change its username, its password or both. A first
 * login needs both; a login that exists needs `currentPassword`, proved under the same lockout as log-in, and a wrong
 * one is `bad_login`. The caller proves the person and signs out the other phones when the password changed.
 */
export async function changeLogin(
	app: EncoreApp,
	personId: string,
	input: { username?: unknown; password?: unknown; currentPassword?: unknown },
	address: string
): Promise<LoginChange> {
	const bad = { ok: false, code: 'bad_request' } as const;
	if (!loginGuard(app).take(address, app.now())) return { ok: false, code: 'rate_limited' };
	if (input.username === undefined && input.password === undefined) return bad;
	if (input.username !== undefined && typeof input.username !== 'string') return bad;
	if (input.password !== undefined && typeof input.password !== 'string') return bad;
	const existing = app.people.loginOf(personId);
	const username = input.username === undefined ? existing?.username : input.username.trim().toLowerCase();
	if (!username || (input.username !== undefined && !USERNAME_RE.test(username))) return bad;
	if (!existing && input.password === undefined) return bad;
	if (input.password !== undefined && passwordProblem(input.password, username)) return bad;
	if (existing) {
		const given = input.currentPassword;
		if (typeof given !== 'string' || !given || given.length > 1024) return bad;
		const proved = await loginGuard(app).serial(existing.username, async () => {
			const row = app.people.loginOf(personId) ?? existing;
			const strikes = { failed: row.failedCount, until: row.lockedUntil };
			const verified = await verifyPassword(given, row.passwordHash);
			const now = app.now();
			if (!lockedNow(strikes, now) && verified) return true;
			app.people.setLoginFailures(personId, ...failuresAfter(strikes, now));
			return false;
		});
		if (!proved) return { ok: false, code: 'bad_login' };
	}
	const taken = () => {
		const holder = app.people.loginByUsername(username);
		return !!holder && holder.personId !== personId;
	};
	if (taken()) return { ok: false, code: 'duplicate' };
	const hash = input.password === undefined ? existing!.passwordHash : await hashPassword(input.password);
	// Checked again after the await: another phone may have claimed the name meanwhile, and the index would throw.
	if (taken()) return { ok: false, code: 'duplicate' };
	app.people.setLogin(personId, username, hash, app.now());
	return { ok: true, username, passwordChanged: !!existing && input.password !== undefined };
}

/** A failed proof's strikes, unless the login is already locked, so guessing can't stretch the lock past its cap. */
function failuresAfter(strikes: Strikes, now: number): [number, number | null] {
	const next = lockedNow(strikes, now) ? strikes : afterFailure(strikes, now);
	return [next.failed, next.until];
}

/** 8 characters with no 0/O, 1/I/L: about 39 bits, read aloud across a room. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const RESET_CODE_LENGTH = 8;
export const RESET_CODE_MS = 15 * 60_000;
export const WRONG_CODE = 'Wrong username or code.';

const sameHash = (a: string, b: string) => timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
/** The HMAC key lives only in this process, so a copy of the DB can't brute-force a live code. A restart voids codes. */
const codeKeys = new WeakMap<EncoreApp, Buffer>();
function codeHash(app: EncoreApp, code: string): string {
	let key = codeKeys.get(app);
	if (!key) codeKeys.set(app, (key = randomBytes(32)));
	return createHmac('sha256', key).update(code).digest('hex');
}
const normalizeCode = (raw: unknown) =>
	typeof raw === 'string' && raw.length <= 64 ? raw.replace(/[\s-]/g, '').toUpperCase() : '';

/**
 * The admin's one-time reset code for a person with a login, or null when they have none. Only its HMAC is kept;
 * a new code replaces the old one and lifts the lock. The caller checks the host capability and logs nothing.
 */
export function issueResetCode(app: EncoreApp, personId: string): { code: string; expiresAt: number } | null {
	if (!app.people.loginOf(personId)) return null;
	const code = Array.from({ length: RESET_CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
	const expiresAt = app.now() + RESET_CODE_MS;
	app.people.setResetCode(personId, codeHash(app, code), expiresAt);
	return { code, expiresAt };
}

/**
 * Redeem a reset code with a new password. Every failure is 401 WRONG_CODE, counts a strike on the same lock as a
 * login, and runs in the username's queue; the code is compared as an HMAC in constant time. The right live code
 * passes the lock, so failed logins can't block recovery; the per-address bucket still bounds guessing. A good code
 * is spent, the password set, and every phone of the person signed out; the route then keeps this one.
 */
export async function redeemResetCode(
	app: EncoreApp,
	input: { username: unknown; code: unknown; password: unknown },
	address: string
): Promise<{ ok: true; person: Person } | Refusal> {
	const guard = loginGuard(app);
	if (!guard.take(address, app.now())) return { ok: false, status: 429, error: TOO_MANY };
	const username = normalizeUsername(input.username);
	// The rules first: they say nothing about whether the username or the code is real.
	const problem = passwordProblem(input.password, username ?? '');
	if (problem) return { ok: false, status: 400, error: problem };
	const raw = String(input.username ?? '');
	const key = username ?? raw.slice(0, 64).toLowerCase();
	return guard.serial(key, async () => {
		const login = username ? app.people.loginByUsername(username) : null;
		const strikes: Strikes = login ? { failed: login.failedCount, until: login.lockedUntil } : guard.unknown(key);
		const now = app.now();
		const code = normalizeCode(input.code);
		const live = !!login?.resetCodeHash && (login.resetExpiresAt ?? 0) > now;
		// Always one compare of two 32-byte hashes, so a missing or expired code costs the same as a wrong one.
		const stored = live ? login!.resetCodeHash! : randomBytes(32).toString('hex');
		const matched = sameHash(codeHash(app, code), stored);
		if (login && live && code.length === RESET_CODE_LENGTH && matched) {
			const hash = await hashPassword(input.password as string);
			app.people.redeemReset(login.personId, hash, app.now());
			endOtherSessions(app, login.personId, '');
			const person = app.people.byId(login.personId);
			if (person) return { ok: true as const, person };
		}
		const next = lockedNow(strikes, now) ? strikes : afterFailure(strikes, now);
		if (login) app.people.setLoginFailures(login.personId, next.failed, next.until);
		else guard.setUnknown(key, next);
		return { ok: false as const, status: 401 as const, error: WRONG_CODE };
	});
}

/** The address the per-address bucket keys on; one shared bucket when the adapter can't say, never no limit. */
export function clientAddress(event: { getClientAddress(): string }): string {
	try {
		return event.getClientAddress() || 'unknown';
	} catch {
		return 'unknown';
	}
}
