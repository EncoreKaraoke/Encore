// T-15 Copy: shut out (#2125, screens/tv/T-15 §11): both states at 1.0 and 1.3 over every crowd and host, no button,
// link or focusable, the remover named (never "the host"), the server's limit, the §12.1a row, and a screen let back
// in leaving T-15 within a second. A too-many screen closes its own socket once told (PartyClient, D-28), so every
// case opens its own page as a removed screen (whose socket stays up) and then loads its own state. The throttled
// trace is tv-perf/T-15.perf.ts.
import type { Browser } from '@playwright/test';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const T15 = TV_SCREENS.find((s) => s.id === 'T-15')!;

/** A shut-out screen at `at` with these overrides, watched for page errors from the start. */
async function shutOut(browser: Browser, baseURL: string, at: Moment, overrides: Record<string, string>, scale = 1) {
	const tv = await openTvRoom(browser, baseURL, { at, overrides: { screen: 'removed' }, scale });
	await watchQuality(tv.page);
	await tv.load(at, undefined, overrides);
	await expect(tv.root).toHaveAttribute('data-screen', 'T-15');
	return tv;
}
const focusables = () =>
	document.querySelectorAll(
		'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
	).length;

for (const scale of TV_SCALES)
	test(`T-15 text fit at ×${scale}: both states at every crowd and host fit; nothing is focusable; the §12.1a row`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(300_000);
		const failures: string[] = [];
		for (const { state, at, c } of tvRuns(T15).filter((r) => r.c.scale === scale)) {
			const overrides = { ...state.overrides!, ...(c.host === 'alex' && { host: 'alex' }) };
			const tv = await shutOut(browser, world.baseURL, at, overrides, scale);
			try {
				const where = `${state.name} at ${caseName(c)}`;
				for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
				// AT-02 (TVS-33, R4C-18): no button, no link, nothing to focus.
				const n = await tv.page.evaluate(focusables);
				if (n) failures.push(`${where}: ${n} focusable`);
				// The row's DOM 40 is the screen's own (§8, "≈ 12"): counted under the TV root, since the page around it
				// (head, scripts, frame) is already about 45 nodes; the whole document stays under the global 800.
				const own = await tv.page.evaluate(() => document.querySelectorAll('[data-tv-root] *').length);
				if (own > T15.budget.maxDom) failures.push(`${where}: DOM ${own} under the TV root, over ${T15.budget.maxDom}`);
				const { maxDom: _row, ...rest } = T15.budget;
				for (const f of await tvBudget(tv.page, { ...rest, sampleMs: 300 })) failures.push(`${where}: ${f}`);
				if (at === 'crowd20' && c.host === 'alex')
					await tv.page.screenshot({ path: testInfo.outputPath(`t15-${state.name.replace(' ', '-')}-x${scale}.png`) });
			} finally {
				await tv.close();
			}
		}
		expect(failures, failures.join('\n')).toEqual([]);
	});

test('AT-03: removed names who took it out, by first name; with no host the word "host" never appears', async ({
	world,
	browser
}) => {
	for (const [at, host, name] of [
		['crowd8', undefined, 'Sam'],
		['crowd8', 'alex', 'Alex']
	] as const) {
		const tv = await openTvRoom(browser, world.baseURL, {
			at,
			overrides: { screen: 'removed', ...(host && { host }) }
		});
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-15');
			await expect(tv.page.locator('h1')).toHaveText('This screen was taken out');
			await expect(tv.page.locator('[data-by]')).toHaveText(name);
			const text = (await tv.page.locator('[data-shut-out]').textContent()) ?? '';
			expect(text).toContain(`${name} took this screen out of the party.`);
			// R4C-15: a person's own name, never "the host", host or not.
			expect(text.toLowerCase()).not.toContain('host');
		} finally {
			await tv.close();
		}
	}
});

test("AT-04: too many says the screen's limit, and the warn icon", async ({ world, browser }) => {
	const tv = await shutOut(browser, world.baseURL, 'crowd8', { screen: 'too-many' });
	try {
		await expect(tv.page.locator('h1')).toHaveText('Too many screens are open');
		// The fixture's shut-out screen is over the prototype's cap of 3; a real one says the box's (T-15-redial).
		await expect(tv.page.locator('[data-shut-out] p')).toContainText('This party already shows on 3 screens.');
		// The socket closed on purpose (connection "full"): the screen stays T-15, never "Can't reach the box".
		await expect(tv.root).toHaveAttribute('data-connection', 'full');
		await tv.page.waitForTimeout(4_000);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-15');
	} finally {
		await tv.close();
	}
});

test('AT-05: let back in (status ok), the screen leaves T-15 within a second', async ({ world, browser }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', overrides: { screen: 'removed' } });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-15');
		const heardAt = await tv.load('crowd8');
		await expect(tv.root).not.toHaveAttribute('data-screen', 'T-15', { timeout: 1_000 });
		expect(Date.now() - heardAt).toBeLessThan(1_000);
	} finally {
		await tv.close();
	}
});

test('T-15 is registered with its §12.1a row', () => {
	expect(T15.budget).toEqual(screenBudget('T-15'));
});
