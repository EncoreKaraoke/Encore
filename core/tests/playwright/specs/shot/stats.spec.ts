// /STATS ON THE SPOTLIGHT GROUND (#1436): the frames at 390 and 320, empty and with a night sung, and the look pinned
// as facts a frame cannot drift from. No card per number, rows split by a 1px rule, one number at the display rung,
// and no layout shift. `STATS_SHOTS_OUT=<dir>` writes the PNGs there.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { queueReady, readySong, transportTap } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { serverPlayback } from '../probe/audio-probe-support';
import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const SIZES = [
	{ width: 390, height: 844 },
	{ width: 320, height: 568 }
];

/** Every layout shift from the first paint on, as CLS sums them (input-driven ones excluded). */
const CLS_OBSERVER = () => {
	const w = window as unknown as { __cls: number };
	w.__cls = 0;
	new PerformanceObserver((list) => {
		for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
			if (!e.hadRecentInput) w.__cls += e.value;
		}
	}).observe({ type: 'layout-shift', buffered: true });
};

test('stats: flat on the ground, empty and after a night, at 390 and 320', async ({ world, browser }, testInfo) => {
	test.setTimeout(240_000);
	const out = process.env.STATS_SHOTS_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const facts: Record<string, unknown> = {};

	async function frames(state: string): Promise<void> {
		for (const size of SIZES) {
			const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: size });
			await ctx.addInitScript(CLS_OBSERVER);
			const page: Page = await ctx.newPage();
			// The gzipped CSS a cold /stats load ships, counted as CLAIM 13 counts its routes.
			let css = 0;
			const bodies: Promise<void>[] = [];
			page.on('response', (r) => {
				if (r.request().resourceType() !== 'stylesheet' || !r.url().startsWith(world.baseURL)) return;
				bodies.push(
					r
						.body()
						.then((b) => void (css += gzipSync(b).length))
						.catch(() => {})
				);
			});
			await page.goto('/stats', { waitUntil: 'networkidle' });
			await Promise.all(bodies);
			await expect(page.locator(SEL.dashTileNumber).first()).toBeVisible();
			await page.evaluate(() => document.fonts.ready.then(() => true));
			const path = join(out, `stats-${state}-${size.width}.png`);
			await page.screenshot({ path, fullPage: true, animations: 'disabled', caret: 'hide' });
			await testInfo.attach(`stats-${state}-${size.width}.png`, { path, contentType: 'image/png' });
			facts[`${state}-${size.width}`] = {
				css,
				...(await page.evaluate(() => {
					const main = document.querySelector('main')!;
					const hero = main.querySelector('.hero .n');
					const rows = [...main.querySelectorAll('.rows > *')];
					return {
						cards: main.querySelectorAll('.encore-card, [data-slot="card"]').length,
						heroPx: hero ? parseFloat(getComputedStyle(hero).fontSize) : null,
						// Every number but the hero stays off the display rung.
						otherNumbersPx: [...main.querySelectorAll('.n')]
							.filter((n) => n !== hero)
							.map((n) => parseFloat(getComputedStyle(n).fontSize)),
						rules: rows.slice(1).map((r) => getComputedStyle(r).borderTopWidth),
						labels: [...main.querySelectorAll('.k')].map((k) => k.textContent?.trim()),
						// #1455: the section heads as drawn, the empty lines' start against their heading's, the bar
						// values, and where the per-day chart opens.
						heads: [...main.querySelectorAll('.grouphead')].map((h) => ({
							text: (h as HTMLElement).innerText.trim(),
							transform: getComputedStyle(h).textTransform
						})),
						emptyOffsets: [...main.querySelectorAll('section')].flatMap((s) => {
							const head = s.querySelector('.grouphead');
							const line = s.querySelector('[data-slot="empty-description"]');
							if (!head || !line) return [];
							const range = document.createRange();
							range.selectNodeContents(line);
							return [Math.round(range.getBoundingClientRect().left - head.getBoundingClientRect().left)];
						}),
						values: [...main.querySelectorAll('.bars .value')].map((v) => v.textContent?.trim()),
						trendAtEnd: (() => {
							const c = main.querySelector<HTMLElement>('.chart');
							return c ? c.scrollLeft + c.clientWidth >= c.scrollWidth - 1 : null;
						})(),
						overflowX: document.documentElement.scrollWidth > window.innerWidth,
						cls: (window as unknown as { __cls: number }).__cls
					};
				}))
			};
			await ctx.close();
		}
	}

	await frames('empty');

	const worker = await startFakeWorker(world);
	try {
		// One song sung on a TV, so the hero, the rows and every chart have something to draw.
		const phone = await world.openPhone('Theo');
		await readySong(world, phone, 'caroline');
		const tv = await world.openTv();
		await phone.goto('/');
		await queueReady(phone, 'caroline');
		const current = async () => (await serverPlayback(world.baseURL)).state.currentEntryId;
		await expect.poll(current, { timeout: 30_000 }).not.toBeNull();
		await transportTap(phone, 'skip');
		await expect.poll(current, { timeout: 15_000 }).toBeNull();
		await tv.close();
	} finally {
		await worker.stop();
	}
	await frames('night');

	writeFileSync(join(out, 'stats-facts.json'), JSON.stringify(facts, null, 2));
	await testInfo.attach('stats-facts.json', { body: JSON.stringify(facts, null, 2), contentType: 'application/json' });
	for (const [frame, f] of Object.entries(facts) as [string, Record<string, unknown>][]) {
		expect(f.cards, `${frame}: a card on /stats`).toBe(0);
		// --type-display, the Spotlight's 34px rung, on the one number that is the screen's point.
		expect(f.heroPx, `${frame}: the hero number`).toBe(34);
		expect(
			(f.otherNumbersPx as number[]).every((px) => px < 34),
			`${frame}: a second display number`
		).toBe(true);
		expect(f.rules, `${frame}: rows split by a 1px rule`).toEqual(['1px']);
		expect(f.labels, `${frame}: sentence-case labels`).toEqual(['Songs sung', 'Ready to sing', 'Different songs']);
		expect(f.overflowX, `${frame}: sideways scroll`).toBe(false);
		const heads = f.heads as { text: string; transform: string }[];
		expect(
			heads.map((h) => h.text),
			`${frame}: section heads`
		).toEqual(expect.arrayContaining(['Most sung', 'Top artists', 'Sings per day']));
		expect(
			heads.every((h) => h.transform === 'none'),
			`${frame}: an uppercase eyebrow`
		).toBe(true);
		expect(
			(f.emptyOffsets as number[]).every((d) => d === 0),
			`${frame}: an empty line off its heading ${JSON.stringify(f.emptyOffsets)}`
		).toBe(true);
		if (frame.startsWith('empty'))
			expect((f.emptyOffsets as number[]).length, `${frame}: empty lines measured`).toBe(3);
		else {
			expect(f.values, `${frame}: one sing reads in the singular`).toContain('1 sing');
			expect(f.trendAtEnd, `${frame}: the per-day chart opens on today`).toBe(true);
		}
		expect(f.cls, `${frame}: layout shift`).toBe(0);
		// The gzipped CSS a cold /stats load shipped on main 9dfe3d7b, with a card per number. Ratchet down only.
		// owner-approved Dec 1: shared Badge + InfoTip on Stats (#1468)
		expect(f.css as number, `${frame}: /stats CSS bytes`).toBeLessThanOrEqual(14_200);
	}
});
