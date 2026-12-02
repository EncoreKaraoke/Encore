// THE HOST PAGE ON THE SPOTLIGHT DESIGN (#1435, docs/design/redesign.md §2). Its three states (a guest at the door,
// the host, the host with a kept person) at 390x844 and 320x568, and the look each must keep: no card, exactly one
// lit surface, exactly one filled button, the same accessible names as before, and no layout shift on load.
// `HOST_FLAT_SHOTS=<dir>` writes the PNGs there.
import { test, expect } from '../../world/fixtures';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SIZES = [
	{ width: 390, height: 844 },
	{ width: 320, height: 568 }
];

/** Every layout shift from document start, so a load that moves `<main>` is caught. */
function recordShifts() {
	const w = window as unknown as { __cls: number };
	w.__cls = 0;
	new PerformanceObserver((list) => {
		for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
			if (!e.hadRecentInput) w.__cls += e.value;
	}).observe({ type: 'layout-shift', buffered: true });
}

/** What the page draws in `<main>`: cards, lit surfaces (an inset ring) and accent-filled buttons, by computed style. */
const look = (p: Page) =>
	p.locator('main').evaluate((main) => {
		// The accent as the page resolves it. An outline button's ground-coloured fill is not an accent fill.
		const probe = main.appendChild(document.createElement('i'));
		probe.style.background = 'var(--accent)';
		const accent = getComputedStyle(probe).backgroundColor;
		probe.remove();
		const filled = (el: Element) => getComputedStyle(el).backgroundColor === accent;
		return {
			cards: main.querySelectorAll('[data-slot="card"]').length,
			lit: [...main.querySelectorAll('*')]
				.filter((el) => getComputedStyle(el).boxShadow.includes('inset'))
				.filter((el) => !el.matches('input, [data-slot="button"]'))
				.map((el) => el.id),
			fills: [...main.querySelectorAll('[data-slot="button"]')].filter(filled).map((el) => el.textContent?.trim())
		};
	});

test('the host page is flat: one lit surface, one fill, the same names, no shift', async ({ world }, testInfo) => {
	test.setTimeout(240_000);
	const out = process.env.HOST_FLAT_SHOTS ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const worker = await startFakeWorker(world);
	try {
		// A kept person, so the host's third state has a row: Theo sings once, then keeps himself.
		await world.openTv();
		const theo = await world.openPhone('Theo');
		await readySong(world, theo, 'caroline');
		await theo.goto('/');
		await singOnce(theo, 'caroline');
		await theo.goto('/settings/you');
		const kept = theo.waitForResponse((r) => r.url().endsWith('/api/me/person') && r.request().method() === 'POST');
		await theo.getByRole('switch', { name: 'Keep on this phone' }).click();
		expect((await kept).status()).toBe(200);

		const ana = await world.openPhone('Ana');
		async function shoot(name: string): Promise<void> {
			const path = join(out, `${name}.png`);
			await ana.screenshot({ path, animations: 'disabled', caret: 'hide' });
			await testInfo.attach(`${name}.png`, { path, contentType: 'image/png' });
		}
		await ana.addInitScript(recordShifts);

		/** `arm` runs after the frame and before the read: the guest's Unlock is disabled, and unfilled, until a key is typed. */
		async function state(
			name: string,
			check: () => Promise<void>,
			lit: string,
			fill: string,
			arm?: () => Promise<void>
		): Promise<void> {
			for (const size of SIZES) {
				await ana.setViewportSize(size);
				await ana.goto('/host');
				await check();
				await ana.evaluate(() => document.fonts.ready.then(() => true));
				// A beat past the first paint, so a late shift lands before it is read.
				await ana.waitForTimeout(500);
				await shoot(`host-${name}-${size.width}`);

				const cls = await ana.evaluate(() => (window as unknown as { __cls: number }).__cls);
				// A page taller than the screen is shot again at its end (the dock is fixed, so a full-page shot hides rows).
				if (await ana.evaluate(() => document.documentElement.scrollHeight > innerHeight)) {
					await ana.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
					await shoot(`host-${name}-${size.width}-end`);
					await ana.evaluate(() => scrollTo(0, 0));
				}
				await arm?.();
				// The pointer off every control, so a hover tint is not read as the fill.
				await ana.mouse.move(0, 0);
				const at = `${name} at ${size.width}`;
				const drawn = await look(ana);
				expect.soft(drawn.cards, `${at}: a card is drawn`).toBe(0);
				expect.soft(drawn.lit, `${at}: the one lit surface`).toEqual([lit]);
				// Polled: the button's colour transitions when Unlock enables.
				await expect
					.poll(async () => (await look(ana)).fills, { message: `${at}: the one filled button`, timeout: 3_000 })
					.toEqual([fill]);
				expect.soft(cls, `${at}: layout shift on load`).toBe(0);
			}
		}

		await state(
			'guest',
			async () => {
				await expect(ana.getByRole('heading', { name: 'Only the host can open this', level: 2 })).toBeVisible();
				await expect(ana.getByRole('textbox', { name: 'Or paste the host key' })).toBeVisible();
				await expect(ana.getByRole('button', { name: 'Unlock' })).toBeVisible();
			},
			'host-off',
			'Unlock',
			// Retried: a fill before hydration lands in the input but not in the page's state.
			() =>
				expect(async () => {
					await ana.getByRole('textbox', { name: 'Or paste the host key' }).fill('a key');
					await expect(ana.getByRole('button', { name: 'Unlock' })).toBeEnabled({ timeout: 500 });
				}).toPass({ timeout: 10_000 })
		);

		await world.becomeHost(ana);
		await state(
			'host',
			async () => {
				await expect(ana.getByRole('heading', { name: 'This phone is the host', level: 2 })).toBeVisible();
				await expect(ana.getByRole('link', { name: 'Open settings' })).toBeVisible();
				await expect(ana.getByRole('button', { name: 'Sign out every host phone' })).toBeVisible();
				// Kept phones moved to /admin's Accounts (proposal 30 v2, PR 5): this page only unlocks.
				await expect(ana.getByRole('heading', { name: 'Kept phones', level: 2 })).toHaveCount(0);
			},
			'host-on',
			'Open settings'
		);
	} finally {
		await worker.stop();
	}
});
