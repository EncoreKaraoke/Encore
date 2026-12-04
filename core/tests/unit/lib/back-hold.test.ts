// AR-34 (#2390): the sheet host closes the newest confirm or event sheet that holds Back, and none once all let go.
import { test, expect } from 'bun:test';
import { closeNewest, holdBack } from '$lib/components/enc/sheet/back-hold';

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
