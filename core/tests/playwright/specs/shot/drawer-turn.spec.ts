// FRAMES AND RECORDINGS of your turn on the Queue drawer (#1670), from the real app: Theo sings, Ana is next. Closed:
// the lip, then the You're up card. Open: now playing with Ana's card under it, then her card wrapping the top. At 390
// and 320, at 100% and 200% text, and two recordings of the handoff. `SHOT_OUT=<dir>` writes them.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LIP = '[data-dock-turn="next"]';
const CARD = '[data-dock-turn="up"]';
// allSettled: a cancelled animation rejects its `finished`, and a cancelled one has settled too.
const settled = (p: Page) => p.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));

async function theoSingsAnaNext(world: World, ana?: Page) {
	const theo = await world.openPhone('Theo');
	const phone = ana ?? (await world.openPhone('Ana'));
	if (ana) await world.joinAs(ana, 'Ana');
	await readySong(world, theo, 'believin');
	await readySong(world, theo, 'prayer');
	await queueReady(theo, 'believin');
	await expect(theo.locator(SEL.npStripTitle)).toBeAttached();
	await queueReady(phone, 'prayer');
	await phone.goto('/');
	await expect(phone.locator(LIP)).toBeVisible();
	return { theo, ana: phone };
}

async function frames(ana: Page, out: string, state: 'next' | 'up') {
	// The "You're up" flood (#1154) covers the screen for the TV's intro hold; the card is under it.
	await expect(ana.getByTestId('youre-up-flood')).toHaveCount(0, { timeout: 30_000 });
	for (const width of [390, 320]) {
		await ana.setViewportSize({ width, height: width === 320 ? 568 : 844 });
		for (const text of [100, 200]) {
			const big = text === 200 ? await ana.addStyleTag({ content: 'html { font-size: 200% !important; }' }) : null;
			await ana.waitForTimeout(300);
			await settled(ana);
			await ana.screenshot({ path: join(out, `drawer-closed-${state}-${width}-${text}.png`) });
			await ana
				.locator(state === 'next' ? LIP : CARD)
				.locator('.dt-lift')
				.click();
			await expect(ana.locator('#queue-sheet')).toBeVisible();
			await settled(ana);
			await ana.screenshot({ path: join(out, `drawer-open-${state}-${width}-${text}.png`) });
			await ana.keyboard.press('Escape');
			await expect(ana.locator('#queue-sheet')).toHaveCount(0);
			await big?.evaluate((s) => (s as Element).remove());
		}
	}
	await ana.setViewportSize({ width: 390, height: 844 });
}

test('drawer turn frames: 390 and 320, 100% and 200% text, closed and open, next and up', async ({
	world
}, testInfo) => {
	test.setTimeout(300_000);
	const out = process.env.SHOT_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const { theo, ana } = await theoSingsAnaNext(world);
		await frames(ana, out, 'next');
		await transportTap(theo, 'skip');
		await expect(ana.locator(CARD)).toBeVisible();
		await frames(ana, out, 'up');
	} finally {
		await worker.stop();
	}
});

for (const open of [false, true]) {
	test(`drawer turn recording: the handoff with the drawer ${open ? 'open' : 'closed'}`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const out = process.env.SHOT_OUT ?? testInfo.outputDir;
		const dir = join(out, `video-${open ? 'open' : 'closed'}`);
		mkdirSync(dir, { recursive: true });
		const worker = await startFakeWorker(world, { seconds: 120 });
		const size = { width: 390, height: 844 };
		const ctx = await browser.newContext({ viewport: size, baseURL: world.baseURL, recordVideo: { dir, size } });
		try {
			const ana = await ctx.newPage();
			const { theo } = await theoSingsAnaNext(world, ana);
			if (open) {
				await ana.locator(LIP).locator('.dt-lift').click();
				await expect(ana.locator('#queue-sheet')).toBeVisible();
			}
			await settled(ana);
			await ana.waitForTimeout(1200);
			await transportTap(theo, 'skip');
			await expect(ana.locator(open ? '#queue-sheet .deck.up' : CARD)).toBeVisible();
			await expect(ana.getByTestId('youre-up-flood')).toHaveCount(0, { timeout: 30_000 });
			await ana.waitForTimeout(1500);
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});
}
