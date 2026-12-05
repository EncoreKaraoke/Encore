// AR-34 (#2390): the sheet host closes the newest confirm or event sheet that holds Back, and none once all let go.
import { test, expect } from 'bun:test';
import { closeNewest, heldSheets, holdBack } from '$lib/components/enc/sheet/back-hold';

test('#2793: a held sheet counts as a sheet up until its last one lets go', () => {
	expect(heldSheets.open).toBe(false);
	const releaseA = holdBack(() => {});
	const releaseB = holdBack(() => {});
	expect(heldSheets.open).toBe(true);
	releaseB();
	expect(heldSheets.open).toBe(true);
	releaseA();
	expect(heldSheets.open).toBe(false);
	// A second release changes nothing.
	releaseA();
	expect(heldSheets.open).toBe(false);
});

test('AR-34: Back closes the newest held sheet; a released one is never closed; none held lets Back go on', () => {
	const closed: string[] = [];
	const releaseA = holdBack(() => closed.push('a'));
	const releaseB = holdBack(() => closed.push('b'));
	expect(closeNewest()).toBe(true);
	expect(closed).toEqual(['b']);
	releaseB();
	releaseA();
	expect(closeNewest()).toBe(false);
	expect(closed).toEqual(['b']);
});
