// AR-34 (#2390): the sheet host closes the newest confirm or event sheet that holds Back, and none once all let go.
import { test, expect } from 'bun:test';
import {
	closeNewest,
	closeOnShallowPop,
	heldSheets,
	holdBack,
	sheetsClosed
} from '$lib/components/enc/sheet/back-hold';

test('#5364: sheetsClosed waits for the last sheet to let go; an info popover never holds it', async () => {
	const order: string[] = [];
	const release = holdBack(() => {});
	const popover = holdBack(() => {}, { sheet: false });
	const closed = sheetsClosed().then(() => order.push('closed'));
	await Promise.resolve();
	await Promise.resolve();
	expect(order).toEqual([]);
	order.push('release');
	release();
	await closed;
	expect(order).toEqual(['release', 'closed']);
	await sheetsClosed();
	popover();
});

const kit = (at: number, nav: number) => ({ 'sveltekit:history': at, 'sveltekit:navigation': nav });

test('C-24-AT-03: a shallow pop (the drawer under the sheet) closes the newest sheet and steps back to its entry', () => {
	const g = globalThis as { history?: { state: unknown } };
	const before = g.history;
	g.history = { state: kit(5, 2) };
	const closed: string[] = [];
	const release = holdBack(() => closed.push('locked'));
	g.history = before;
	// Another navigation's entry is beforeNavigate's; the sheet's own entry is the step back landing.
	expect(closeOnShallowPop(kit(4, 1))).toBe(0);
	expect(closeOnShallowPop(kit(5, 2))).toBe(0);
	expect(closed).toEqual([]);
	expect(closeOnShallowPop(kit(4, 2))).toBe(1);
	expect(closed).toEqual(['locked']);
	release();
	expect(closeOnShallowPop(kit(4, 2))).toBe(0);
});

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

test('an open info popover holds Back but is not a sheet, so toasts stay put', () => {
	const closed: string[] = [];
	const release = holdBack(() => closed.push('pop'), { sheet: false });
	expect(heldSheets.open).toBe(false);
	expect(closeNewest()).toBe(true);
	expect(closed).toEqual(['pop']);
	release();
	expect(closeNewest()).toBe(false);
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
