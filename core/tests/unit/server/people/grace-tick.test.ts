// #4246: the reaper's 3 s tick wrote `UPDATE person_devices` every time, with no grace waiting to run out.
import { expect, spyOn, test } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { personDevices } from '$lib/server/db/schema';
import { PeopleRepository, ROTATION_GRACE_MS } from '$lib/server/people/repository';

const T0 = 1_700_000_000_000;

test('the tick writes only when a grace is due, and still clears one that is', () => {
	const db = migratedDb();
	const people = new PeopleRepository(db);
	const { token } = people.create('Sam', 1, T0);
	const deviceId = db.select().from(personDevices).all()[0]!.id;
	const update = spyOn(db, 'update');

	// Boot: a grace from before a restart may be waiting, so the first tick looks.
	people.clearExpiredGrace(T0);
	const boot = update.mock.calls.length;
	for (let t = 1; t <= 20; t++) people.clearExpiredGrace(T0 + t * 3_000);
	expect(update.mock.calls.length, 'nothing pending: no write').toBe(boot);

	people.rotate(deviceId, token, T0 + 60_000);
	const rotated = update.mock.calls.length;
	people.clearExpiredGrace(T0 + 60_000 + ROTATION_GRACE_MS - 1);
	expect(update.mock.calls.length, 'not due yet: no write').toBe(rotated);
	people.clearExpiredGrace(T0 + 60_000 + ROTATION_GRACE_MS);
	expect(db.select().from(personDevices).all()[0]).toMatchObject({ prevValidUntil: null, rotationSalt: null });
	const cleared = update.mock.calls.length;
	people.clearExpiredGrace(T0 + 60_000 + ROTATION_GRACE_MS + 3_000);
	expect(update.mock.calls.length, 'cleared: no write').toBe(cleared);
});
