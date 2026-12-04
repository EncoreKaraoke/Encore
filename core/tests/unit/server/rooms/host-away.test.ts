// D-02 / D-20: a host whose phone goes away keeps host; at `opensAt` (away since + the room's presence grace) their
// locks stop applying, and they come back with the phone (DL-OWN-06). Through the real PresenceTracker, settings and
// RoomRepository. ENC-API-011 (#1911).
import { test, expect } from 'bun:test';
import { read } from '$test';
import { migratedDb } from '$lib/server/db/test-db';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { PresenceTracker, AWAY_AFTER_MS } from '$lib/server/realtime/presence';
import { hostLocksOpen, hostNow, roomGate } from '$lib/server/rooms/room-gate';

const T0 = 1_700_000_000_000;
const GRACE_MIN = 3;

function harness() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const settings = new SettingsRepository(db);
	const presence = new PresenceTracker();
	const clock = { t: T0 };
	const app = { rooms, settings, presence, activeRoomId: rooms.create(T0).id, now: () => clock.t };
	settings.setRoom({ presenceGraceMinutes: GRACE_MIN }, app.activeRoomId);
	rooms.takeHost(app.activeRoomId, 'host', T0);
	rooms.setHostLocks(app.activeRoomId, ['skip']);
	presence.connect('host', T0);
	presence.connect('guest', T0);
	return { app, clock, presence };
}

test('with the host away past opensAt, a locked control returns yes; when the host returns it is locked again', () => {
	const { app, clock, presence } = harness();
	expect(roomGate(app, 'guest', 'skip')).toMatchObject({ ok: false, code: 'locked' });

	// The host's phone closes. Inside D-20's minute it is still here, and so are the locks.
	clock.t = T0 + 1_000;
	presence.disconnect('host', clock.t);
	const dropped = clock.t;
	clock.t = dropped + AWAY_AFTER_MS - 1;
	expect(hostNow(app)?.away).toBeUndefined();

	// Away: still host, `away` says when the locks open, and until then they hold.
	clock.t = dropped + AWAY_AFTER_MS;
	const away = hostNow(app)!;
	expect(away.by).toEqual({ singerId: 'host' });
	expect(away.away).toEqual({
		since: new Date(dropped).toISOString(),
		opensAt: new Date(dropped + GRACE_MIN * 60_000).toISOString()
	});
	expect(roomGate(app, 'guest', 'skip')).toMatchObject({ ok: false, code: 'locked' });
	expect(hostLocksOpen(away, clock.t)).toBe(false);

	// Past opensAt the lock stops applying.
	clock.t = dropped + GRACE_MIN * 60_000;
	expect(hostLocksOpen(hostNow(app), clock.t)).toBe(true);
	expect(roomGate(app, 'guest', 'skip')).toEqual({ ok: true });
	expect(app.rooms.host(app.activeRoomId)?.locks).toEqual(['skip']);

	// The host's phone comes back: locked again.
	presence.connect('host', clock.t);
	expect(hostNow(app)?.away).toBeUndefined();
	expect(roomGate(app, 'guest', 'skip')).toMatchObject({ ok: false, code: 'locked' });
});

test('a host who goes away keeps host, even once their presence record is gone (DL-OWN-06)', () => {
	const { app, clock, presence } = harness();
	clock.t = T0 + 1_000;
	presence.disconnect('host', clock.t);
	const dropped = clock.t;
	clock.t = dropped + AWAY_AFTER_MS;
	expect(hostNow(app)?.away?.since).toBe(new Date(dropped).toISOString());
	// The presence sweep lets them go (no songs, grace over) and forgets the record: hosting stays, still away.
	// The first sweep starts their grace clock; one past the grace lets them go.
	const sweep = () => presence.evaluate({ now: clock.t, graceMs: GRACE_MIN * 60_000, hasPendingSongs: () => false });
	sweep();
	clock.t += GRACE_MIN * 60_000;
	expect(sweep().gone).toEqual(['host']);
	expect(presence.awaySinceOf('host')).toBeUndefined();
	const host = hostNow(app)!;
	expect(host.by.singerId).toBe('host');
	expect(host.away?.since).toBe(new Date(dropped).toISOString());
	expect(roomGate(app, 'guest', 'skip')).toEqual({ ok: true });
});

test('a quiet open socket counts as away from its last beat', () => {
	const { app, clock } = harness();
	clock.t = T0 + 2 * 60_000;
	expect(hostNow(app)?.away?.since).toBe(new Date(T0).toISOString());
});

test('with no presence wired (a harness, or a host who never connected), the host is never away', () => {
	const { app } = harness();
	const { presence: _p, ...noPresence } = app;
	expect(hostNow(noPresence)?.away).toBeUndefined();
	expect(hostNow({ ...app, presence: new PresenceTracker() })?.away).toBeUndefined();
});

test('the room channel sends notice.open once when the locks lift, and the deltas when the host is back', () => {
	// Pinned where it is wired: the sweep and every socket edge run `hostAwaySweep`, which only acts on a change.
	const src = read('src/lib/server/ws/room.ts');
	const sweep = src.split('function hostAwaySweep(): void {')[1]!.split('\n\t}')[0]!;
	expect(sweep).toContain('const open = hostLocksOpen(host, app.now());');
	expect(sweep).toContain('if (open === locksOpen) return;');
	expect(sweep).toContain("roomChanged({ key: 'notice.open', by: host.by,");
	expect(src.split('function refreshMembership(): void {')[1]!.split('\n\t}')[0]).toContain('hostAwaySweep();');
	expect(src).toContain('host: hostNow(app)');
});
