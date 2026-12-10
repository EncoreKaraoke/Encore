import { expect, type Page } from '@playwright/test';

/** #5253: the live region `sel`, which must be in the page already (role status, no words yet: a region mounted with
 *  its words isn't reliably read). Returns a reader of the sentences it was filled with since, in order, which also
 *  checks it is still the same node. */
export async function readsOf(page: Page, sel: string): Promise<() => Promise<string[]>> {
	const region = page.locator(sel);
	await expect(region).toHaveAttribute('role', 'status');
	await expect(region).toHaveText('');
	const handle = await region.elementHandle();
	await handle!.evaluate((el) => {
		const w = window as unknown as { __reads: string[] };
		w.__reads = [];
		new MutationObserver(() => {
			const text = el.textContent?.trim() ?? '';
			if (text) w.__reads.push(text);
		}).observe(el, { subtree: true, childList: true, characterData: true });
	});
	return async () => {
		expect(await handle!.evaluate((el) => el.isConnected), 'the region is the one from boot').toBe(true);
		return page.evaluate(() => (window as unknown as { __reads: string[] }).__reads);
	};
}
