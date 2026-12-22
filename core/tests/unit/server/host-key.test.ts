// The admin key: what unlocks it, what it stores, and what ends it. docs/SERVER.md#the-host-key
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, ADMIN_SESSION_MS, adminLinkLine, adminTokenProblem } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { adminSessions } from '$lib/server/db/schema';

const NOW = 1_700_000_000_000;
const LONG = 'a-fixed-host-key-of-plenty-length';

test('D-03 the boot log prints the Admin link, with the minted key or the env-var placeholder', () => {
	expect(adminLinkLine('http://192.168.1.20:3000', 'k3y')).toBe(
		'[core] Admin link: http://192.168.1.20:3000/admin#k=k3y  (open it to sign in to Admin; a new one is made at every start)'
	);
	expect(adminLinkLine('http://localhost:3000', null)).toBe(
		'[core] Admin link: http://localhost:3000/admin#k=<your ENCORE_ADMIN_TOKEN>'
	);
});

test('signing out one session (this browser) leaves every other session in', () => {
	const key = new HostKey(new KeySessions(migratedDb()), LONG);
	const mine = key.open(NOW);
	const other = key.open(NOW);
	expect(key.until(mine, NOW)).toBe(NOW + ADMIN_SESSION_MS);
	key.revoke(mine);
	key.revoke(undefined);
	expect(key.isHost(mine, NOW)).toBe(false);
	expect(key.isHost(other, NOW)).toBe(true);
});

test('a fixed key under 24 characters is refused outright, and unset or long enough is fine', () => {
	expect(adminTokenProblem('abc')).toContain('at least 24');
	expect(adminTokenProblem('x'.repeat(23))).not.toBeNull();
	expect(adminTokenProblem('x'.repeat(24))).toBeNull();
	expect(adminTokenProblem(undefined)).toBeNull();
	expect(adminTokenProblem('   ')).toBeNull();
	expect(() => new HostKey(new KeySessions(migratedDb()), 'abc')).toThrow('at least 24');
});

test('a minted key is held in memory for the boot line and the admin link (D-30), and matches', () => {
	const key = new HostKey(new KeySessions(migratedDb()), undefined);
	const minted = key.mintedKey();
	expect(minted).toMatch(/^[A-Za-z0-9_-]{43}$/);
	expect(key.fixed).toBe(false);
	expect(key.matches(minted)).toBe(true);
});

test('ENCORE_ADMIN_TOKEN fixes the key, is never handed back, and cannot be rotated', () => {
	const db = migratedDb();
	const key = new HostKey(new KeySessions(db), '  correct-horse-battery-staple  ');
	const session = key.open(NOW);
	expect(key.fixed).toBe(true);
	expect(key.mintedKey()).toBeNull();
	expect(key.rotate(session)).toBeNull();
	expect(key.matches('correct-horse-battery-staple')).toBe(true);
	expect(key.isHost(session, NOW)).toBe(true);
});

test('D-30 rotate: the old key stops matching, the caller stays in, every other key session is out', () => {
	const key = new HostKey(new KeySessions(migratedDb()), undefined);
	const old = key.mintedKey()!;
	const mine = key.open(NOW);
	const other = key.open(NOW);
	const fresh = key.rotate(mine);
	expect(fresh).toMatch(/^[A-Za-z0-9_-]{43}$/);
	expect(fresh).not.toBe(old);
	expect(key.mintedKey()).toBe(fresh);
	expect(key.matches(old)).toBe(false);
	expect(key.matches(fresh)).toBe(true);
	expect(key.isHost(mine, NOW)).toBe(true);
	expect(key.isHost(other, NOW)).toBe(false);
	// A login caller has no row to keep: every key session goes.
	const third = key.open(NOW);
	key.rotate(undefined);
	expect(key.isHost(mine, NOW)).toBe(false);
	expect(key.isHost(third, NOW)).toBe(false);
});

test('anything but the key is refused, including the wrong type and a prefix', () => {
	const key = new HostKey(new KeySessions(migratedDb()), 'correct-horse-battery-staple');
	for (const wrong of ['', 'correct-horse', 'correct-horse-battery-staplex', null, undefined, 42, ['x'], {}])
		expect(key.matches(wrong)).toBe(false);
});

test('a session is stored as a hash, resolves until it expires, and a guessed or planted cookie never does', () => {
	const db = migratedDb();
	const key = new HostKey(new KeySessions(db), LONG);
	const token = key.open(NOW);
	const rows = db.select().from(adminSessions).all();
	expect(rows).toHaveLength(1);
	expect(rows[0]!.tokenHash).not.toBe(token);
	expect(rows[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);

	expect(key.isHost(token, NOW + 1)).toBe(true);
	expect(key.isHost(token, NOW + ADMIN_SESSION_MS)).toBe(false);
	// The stored hash is not itself a credential: a copied DB cannot be replayed as a cookie.
	expect(key.isHost(rows[0]!.tokenHash, NOW + 1)).toBe(false);
	expect(key.isHost('planted-from-another-port', NOW)).toBe(false);
	expect(key.isHost(undefined, NOW)).toBe(false);
});

test('signing out every host phone ends every session, and pruning drops only the expired', () => {
	const db = migratedDb();
	const key = new HostKey(new KeySessions(db), LONG);
	const old = key.open(NOW - ADMIN_SESSION_MS);
	const fresh = key.open(NOW);
	key.pruneExpired(NOW);
	expect(db.select().from(adminSessions).all()).toHaveLength(1);
	expect(key.isHost(old, NOW)).toBe(false);
	expect(key.isHost(fresh, NOW)).toBe(true);
	key.revokeAll();
	expect(key.isHost(fresh, NOW)).toBe(false);
});
