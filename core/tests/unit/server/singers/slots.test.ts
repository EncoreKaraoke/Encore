// ENC-API-069 (D-27, R9, OD-04): a singer's colour is one of 10 slots. Any slot may be chosen, even one someone
// holds, since a name always shows beside it; with none chosen the server suggests a free one.
import { test, expect, afterEach } from 'bun:test';
import { Database } from 'bun:sqlite';
import { GET as preview } from '$routes/api/join/[code]/+server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { doJoin, suggestSlot } from '$lib/server/singers/join';
import { migratedDb } from '$lib/server/db/test-db';
import { legacySlotColor, slotOfLegacyColor } from '$lib/ws/legacy-adapter';
import type { Slot } from '$lib/contract';

const APP_KEY = Symbol.for('encore.app');
const NOW = 1_700_000_000_000;
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as Slot[];

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(1);
	let now = NOW;
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		settings: new SettingsRepository(db),
		state: { entries: [] as unknown[] },
		publish: () => {},
		now: () => (now += 1000)
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const join = (displayName: string, body: { slot?: Slot; color?: string } = {}) =>
		doJoin(app as never, { displayName, ...body }).singer;
	return { app, room, join };
}

async function previewOf(code: string) {
	const url = new URL(`http://x/api/join/${code}`);
	const res = await preview({
		url,
		params: { code },
		request: new Request(url),
		cookies: { get: () => undefined },
		getClientAddress: () => '10.0.0.1'
	} as never);
	return (
		(await res.json()) as { data: { names: string[]; taken: Partial<Record<Slot, string>>; suggestedSlot: Slot } }
	).data;
}

test('the server suggests the lowest free slot, and the least-used one once all ten are held', () => {
	expect(suggestSlot([])).toBe(1);
	expect(suggestSlot([1, 2, 4])).toBe(3);
	expect(suggestSlot(ALL)).toBe(1);
	expect(suggestSlot([...ALL, 1, 2, 3])).toBe(4);
});

test('a slot someone already holds may be chosen (R9); with none chosen, join suggests a free one', () => {
	const { join } = installApp();
	expect(join('Alex', { slot: 3 }).slot).toBe(3);
	expect(join('Sam', { slot: 3 }).slot).toBe(3);
	expect(join('Jo').slot).toBe(1);
	expect(join('Ruth').slot).toBe(2);
});

test('the join preview offers all ten slots with who holds each, names beside them, and a suggested free one', async () => {
	const { join, room } = installApp();
	join('Alex', { slot: 3 });
	join('Sam', { slot: 3 });
	join('Jo', { slot: 1 });
	const body = await previewOf(room.code);
	expect(body.taken).toEqual({ 3: 'Alex', 1: 'Jo' });
	expect(body.names.sort()).toEqual(['Alex', 'Jo', 'Sam']);
	expect(body.suggestedSlot).toBe(2);
});

test('the old screens still read a colour, and the colour they send maps back to the same slot', () => {
	for (const slot of ALL) expect(slotOfLegacyColor(legacySlotColor(slot))).toBe(slot);
	expect(new Set(ALL.map(legacySlotColor)).size).toBe(10);
	const { join } = installApp();
	const sent = join('Old phone', { color: legacySlotColor(7) });
	expect(sent.slot).toBe(7);
	expect(sent.color).toBe(legacySlotColor(7));
});

test('no colour column remains, and every stored person and singer has a slot from 1 to 10', () => {
	const { app } = installApp();
	const sqlite = (app.db as unknown as { $client: Database }).$client;
	for (const table of ['singers', 'people']) {
		const cols = sqlite.query(`PRAGMA table_info(${table})`).all() as { name: string; notnull: number }[];
		expect(cols.map((c) => c.name)).not.toContain('color');
		expect(cols.find((c) => c.name === 'slot')?.notnull).toBe(1);
	}
	for (const bad of [0, 11]) {
		const insert = () =>
			sqlite.run(`INSERT INTO people (id, display_name, slot, created_at) VALUES ('p${bad}', 'X', ?, 1)`, [bad]);
		expect(insert).toThrow(/CHECK constraint failed/);
	}
	expect(app.people.create('Kept', 10, NOW).person.slot).toBe(10);
});
