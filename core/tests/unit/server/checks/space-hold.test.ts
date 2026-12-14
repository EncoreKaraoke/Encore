// #4246: a quiet room heard `room.patch {checks}` about once a minute, because the free space moved 0.1 GB as the
// disk churned. The space figure is news when it moves a gigabyte, or the check turns red or back.
import { expect, test } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
import { RoomChecks } from '$lib/server/checks/service';
import type { CheckFacts } from '$lib/server/checks/build';
import type { ChecksDeps } from '$lib/server/checks/deps';

const T0 = 1_700_000_000_000;
const MEDIAN = 60e6;

function room() {
	let free = 325.4e9;
	let now = T0;
	const gather = async (): Promise<CheckFacts> => ({
		now,
		tvName: 'Living room TV',
		tvAudio: 'ok',
		sound: 'heard',
		joinAddress: 'encore.local:3000',
		joinHttps: true,
		workers: [{ capabilities: ['fetch:ytdlp'], notes: [] }],
		canMake: true,
		typicalMinutes: 2.4,
		recheckAt: null,
		space: { freeBytes: free, songs: Math.floor(free / MEDIAN) },
		lastPlayed: { title: 'Valerie' },
		adminName: 'Ruth'
	});
	const checks = new RoomChecks(migratedDb(), gather as never);
	let told = 0;
	const app = {
		activeRoomId: 'room-1',
		outbox: { ...quietOutbox(), roomChanged: () => void told++ }
	} as unknown as ChecksDeps;
	const space = () => checks.list().find((c) => c.id === 'space')!;
	return {
		checks,
		space,
		told: () => told,
		at: async (bytes: number) => {
			free = bytes;
			now += 15_000;
			return checks.refresh(app);
		}
	};
}

test('the free space drifting under a gigabyte tells the room nothing', async () => {
	const r = room();
	await r.at(325.4e9);
	const first = r.told();
	for (const gb of [325.2, 325.3, 324.9, 324.6, 325.1]) await r.at(gb * 1e9);
	expect(r.told()).toBe(first);
	expect(r.space().line).toBe('325.4 GB free: room for about 5423 more songs.');
});

test('a gigabyte moved is news, and so is turning red', async () => {
	const r = room();
	await r.at(325.4e9);
	const first = r.told();
	await r.at(324.3e9);
	expect(r.told()).toBe(first + 1);
	expect(r.space().line).toBe('324.3 GB free: room for about 5405 more songs.');

	// Almost full is 10 songs: 0.66 GB to 0.54 GB is under a gigabyte, but the check turns red.
	await r.at(0.66e9);
	const near = r.told();
	await r.at(0.54e9);
	expect(r.told()).toBe(near + 1);
	expect(r.space().state).toBe('not-ready');
});
