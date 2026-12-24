// #3903: a quiet host's "locks lift in N min" reads core's `opensAt` against core's clock on all three screens (the
// Now card, the Locked sheet, the Room hub), so a phone whose own clock is off shows one number, not three.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '$test';
import type { HostState } from '$lib/contract';
import { lockViewOf } from '$lib/client/host/lock';
import { hostCardOf } from '$lib/client/room/hub';

const SERVER_NOW = Date.parse('2026-12-08T21:40:00Z');
const host: HostState = {
	by: { singerId: 'alex' },
	since: '2026-12-08T20:00:00Z',
	locks: ['skip'],
	all: false,
	away: { since: '2026-12-08T21:35:00Z', opensAt: new Date(SERVER_NOW + 4 * 60_000).toISOString() }
} as HostState;
const alex = { singerId: 'alex', name: 'Alex', firstName: 'Alex' } as never;

test('read at core’s now, the Locked sheet and the Room hub give the same minutes as the deadline is from', () => {
	expect(lockViewOf(host, () => alex, SERVER_NOW)?.away).toEqual({ opensInMin: 4 });
	expect(hostCardOf(host, 'me', () => 'Alex', SERVER_NOW)).toMatchObject({ quiet: 'Locks lift in 4 min' });
	// A phone 3 min fast, on its own clock, would say 1 min: the drift this fixes.
	expect(lockViewOf(host, () => alex, SERVER_NOW + 3 * 60_000)?.away).toEqual({ opensInMin: 1 });
});

test('every screen that counts the quiet host’s minutes ticks on party.serverNow(), never the page’s clock', () => {
	for (const file of ['src/lib/client/drawer/PartyNowCard.svelte', 'src/lib/client/room/RoomSettings.svelte']) {
		const src = readFileSync(join(repoRoot, file), 'utf8');
		expect(src, file).toContain('nowMs = party.serverNow()');
		expect(src, file).not.toMatch(/nowMs = Date\.now\(\)|nowMs = \$state\(Date\.now\(\)\)/);
	}
	// C-24 §7: the Locked sheet and the page plate share one 15 s clock (`lockClock`), ticked on core's.
	for (const file of ['src/lib/client/host/PartyLocked.svelte', 'src/lib/client/room/RoomShell.svelte']) {
		const src = readFileSync(join(repoRoot, file), 'utf8');
		expect(src, file).toContain('holdLockClock(() => party.serverNow())');
		expect(src, file).toContain('lockClock.now || party.serverNow()');
	}
});
