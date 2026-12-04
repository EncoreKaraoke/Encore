// The capability gate, split as proposal 30 v2 does Settings: a joined singer reads the Party; only the admin runs the
// Server (processing, the library, accounts, the network). The room's own controls are canRoom()'s (D-02), pinned in
// tests/unit/routes/api/room/host.test.ts and the routes that ask it.
import { test, expect } from 'bun:test';
import { read } from '$test';
import { can, type Capability } from '$lib/server/capabilities';

const PARTY: Capability[] = ['player:control', 'screens:manage', 'ready:check'];
const HOST: Capability[] = [
	'settings:write-processing',
	'settings:write-global',
	'operator:read',
	'media:delete',
	'media:edit',
	'people:reset'
];
const ALL = [...PARTY, ...HOST];

test('a joined singer holds every party capability', () => {
	for (const cap of PARTY) expect(can({ singerId: 's1' }, cap)).toBe(true);
});

test('a joined singer holds no host capability', () => {
	for (const cap of HOST) expect(can({ singerId: 's1' }, cap)).toBe(false);
});

test('the host holds every capability, joined or not', () => {
	for (const cap of ALL) {
		expect(can({ host: true }, cap)).toBe(true);
		expect(can({ host: true, singerId: 's1' }, cap)).toBe(true);
	}
});

test('a socket that never joined holds none', () => {
	// The real change: player:command had NO gate — any socket on the LAN could pause, skip or seek the music.
	for (const cap of ALL) expect(can({ singerId: undefined }, cap)).toBe(false);
});

test('a missing or empty actor is refused rather than treated as trusted', () => {
	for (const cap of ALL) {
		expect(can(null, cap)).toBe(false);
		expect(can(undefined, cap)).toBe(false);
		expect(can({}, cap)).toBe(false);
		expect(can({ singerId: '' }, cap)).toBe(false);
		expect(can({ host: false, singerId: 's1' }, cap)).toBe(PARTY.includes(cap));
	}
});

// API-07: the room controls left can() for canRoom(), so no capability names one and no admin bypass reaches them.
test('no capability names a room control any more', () => {
	const src = read('src/lib/server/capabilities.ts');
	for (const gone of [
		'queue:remove-any',
		'queue:reorder-any',
		'settings:write-room',
		'screens:remove',
		'night:show',
		'people:remove-away',
		'people:remove-any'
	])
		expect(src).not.toContain(`'${gone}'`);
});
