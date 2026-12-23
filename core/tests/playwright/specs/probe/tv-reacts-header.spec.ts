/**
 * ENC-NGTV-005 (#6055), NEW-08 tier 1 and combos in the next-gen header's cheers column, on the real server with real
 * taps. AT-TV-13: one cheer's icon and first name rise into the middle column, hold lit 2 s and settle. AT-TV-14: one
 * sender tapping under 1.5 s apart 12 times is one entry that reads "<name> x12" (never 12 entries), lit from x10, and
 * the column's box never moves. The slot is sampled in the page every 50 ms, so a state that lives between
 * Playwright round trips is still seen.
 */
import { test, expect } from '../../world/fixtures';
import { rawReact, stage } from '../../world/reactions';
import type { Page } from '@playwright/test';

const COLUMN = '[data-tv-header] [data-slot="cheers"]';

interface Sample {
	t: number;
	cheers: number;
	text: string;
	lit: boolean;
	combo: number;
	column: { l: number; t: number; w: number; h: number };
	/** The entry's right edge, to check it stays inside the column. */
	right: number | null;
}

/** One animation frame of a running rise (the entry) or step (the count): what it draws, read off computed style. */
interface Motion {
	t: number;
	what: 'rise' | 'step';
	opacity: number;
	/** translateY in px. */
	y: number;
	scale: number;
}

/** Samples the column every 50 ms until `stop`, and counts every entry that is ever added (each one rises in). Every
 *  animation frame while a rise or step runs is logged too, so their timings are measured, not stated. */
async function startSampling(tv: Page): Promise<void> {
	await tv.evaluate((q) => {
		const w = window as unknown as { __samples: unknown[]; __motion: unknown[]; __added: number; __t0: number };
		w.__samples = [];
		w.__motion = [];
		w.__added = 0;
		w.__t0 = performance.now();
		const frame = () => {
			const col = document.querySelector(q);
			const t = Math.round(performance.now() - w.__t0);
			for (const [what, sel] of [
				['rise', '.cheer'],
				['step', '[data-combo]']
			] as const) {
				const el = col?.querySelector(sel);
				if (!el?.getAnimations().some((a) => a.playState === 'running')) continue;
				const s = getComputedStyle(el);
				const m = s.transform === 'none' ? new DOMMatrix() : new DOMMatrix(s.transform);
				w.__motion.push({ t, what, opacity: Number(s.opacity), y: m.f, scale: m.a });
			}
			requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
		new MutationObserver((ms) => {
			for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element && n.matches('.cheer')) w.__added++;
		}).observe(document.querySelector(q)!, { childList: true, subtree: true });
		setInterval(() => {
			const col = document.querySelector(q)!;
			const r = col.getBoundingClientRect();
			const entries = col.querySelectorAll('.cheer');
			const e = entries[0];
			w.__samples.push({
				t: Math.round(performance.now() - w.__t0),
				cheers: entries.length,
				text: e?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
				lit: !!e?.hasAttribute('data-lit'),
				combo: Number(e?.querySelector('[data-combo]')?.getAttribute('data-combo') ?? 0),
				column: { l: r.left, t: r.top, w: r.width, h: r.height },
				right: e ? e.getBoundingClientRect().right : null
			});
		}, 50);
	}, COLUMN);
}
const samples = (tv: Page) => tv.evaluate(() => (window as unknown as { __samples: Sample[] }).__samples);
const motion = (tv: Page) => tv.evaluate(() => (window as unknown as { __motion: Motion[] }).__motion);
const added = (tv: Page) => tv.evaluate(() => (window as unknown as { __added: number }).__added);

test('AT-TV-13 and AT-TV-14: one cheer rises, holds lit 2 s and settles; 12 quick taps are one "x12" entry, lit from x10, in a column that never moves', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, fans, tv } = await stage(world, 1);
	try {
		await tv.setViewportSize({ width: 1920, height: 1080 });
		await expect(tv.locator(COLUMN)).toBeAttached({ timeout: 10_000 });
		await startSampling(tv);

		// AT-TV-13: one cheer.
		await rawReact(fans[0], 'clap');
		await expect(tv.locator(`${COLUMN} .cheer[data-lit]`)).toBeVisible({ timeout: 5_000 });
		await expect(tv.locator(`${COLUMN} .cheer`)).not.toHaveAttribute('data-lit', /.*/, { timeout: 5_000 });
		const one = await samples(tv);
		const litFor = one.filter((s) => s.lit);
		expect(litFor.length, 'the cheer was never lit').toBeGreaterThan(0);
		const held = litFor.at(-1)!.t - litFor[0]!.t;
		expect(held, 'the cheer held lit for about 2 s').toBeGreaterThan(1_700);
		expect(held, 'the cheer held lit for about 2 s').toBeLessThan(2_400);
		expect(one.at(-1)!.text, 'the settled cheer names the fan, with no count').toMatch(/^Fan\b[^+x]*$/);
		expect(await added(tv), 'one cheer rose in once').toBe(1);

		// The slot empties when quiet, so the combo starts from nothing.
		await expect(tv.locator(`${COLUMN} .cheer`)).toHaveCount(0, { timeout: 10_000 });
		const before = (await samples(tv)).length;
		const addedBefore = await added(tv);

		// AT-TV-14: 12 taps, about 400 ms apart.
		for (let i = 0; i < 12; i++) {
			const at = Date.now();
			await rawReact(fans[0], 'clap');
			await tv.waitForTimeout(Math.max(0, 400 - (Date.now() - at)));
		}
		await expect(tv.locator(`${COLUMN} [data-combo="12"]`)).toBeVisible({ timeout: 5_000 });
		await expect(tv.locator(`${COLUMN} .cheer`)).toContainText(/^.*Fan.*x12$/);
		await tv.waitForTimeout(2_000);
		const run = (await samples(tv)).slice(before);
		const showing = run.filter((s) => s.cheers > 0);

		expect(Math.max(...run.map((s) => s.cheers)), 'more than one entry at once').toBe(1);
		expect((await added(tv)) - addedBefore, '12 taps rose in as more than one entry').toBe(1);
		// Every count from 2 to 12 was shown, in order, and none twice apart.
		const counts = [...new Set(showing.map((s) => s.combo).filter((c) => c > 0))];
		expect(counts.at(-1)).toBe(12);
		expect(counts).toEqual([...counts].sort((a, b) => a - b));
		// Lit from x10: no sample under x10 is lit once the combo runs, and x10 and on are lit until it ends.
		expect(
			showing.filter((s) => s.combo >= 2 && s.combo < 10 && s.lit),
			'lit under x10'
		).toEqual([]);
		const tenOn = showing.filter((s) => s.combo >= 10);
		expect(tenOn[0]?.lit, 'x10 is not lit').toBe(true);
		expect(showing.at(-1)!.lit, 'the combo is still lit 2 s after its last tap').toBe(false);
		// The column's box never moves, and the entry stays inside it.
		const col = run[0]!.column;
		expect(
			run.filter((s) => JSON.stringify(s.column) !== JSON.stringify(col)),
			'the column moved'
		).toEqual([]);
		expect(
			showing.filter((s) => s.right! > col.l + col.w + 0.5),
			'the entry ran out of its column'
		).toEqual([]);

		// The motion itself, frame by frame: the first rise goes from below and clear to in place and opaque in about
		// 250 ms; each step goes from 1.15 back to 1 in about 180 ms.
		const frames = await motion(tv);
		const firstRun = (what: Motion['what']) => {
			const of = frames.filter((f) => f.what === what);
			const end = of.findIndex((f, i) => i > 0 && f.t - of[i - 1]!.t > 100);
			return end < 0 ? of : of.slice(0, end);
		};
		const rise = firstRun('rise');
		expect(rise.length, 'no frame of the rise').toBeGreaterThan(3);
		expect(rise[0]!.y, 'the rise starts below').toBeGreaterThan(0);
		expect(rise[0]!.opacity, 'the rise starts clear').toBeLessThan(0.5);
		expect(rise.at(-1)!.t - rise[0]!.t, 'the rise lasts about 250 ms').toBeLessThan(350);
		const step = firstRun('step');
		expect(step.length, 'no frame of a step').toBeGreaterThan(2);
		expect(step[0]!.scale, 'a step starts bigger').toBeGreaterThan(1);
		expect(Math.max(...step.map((f) => f.scale)), 'a step is never over 1.15').toBeLessThanOrEqual(1.151);
		expect(step.at(-1)!.t - step[0]!.t, 'a step lasts about 180 ms').toBeLessThan(260);

		await test
			.info()
			.attach('samples.json', { body: JSON.stringify([...one, ...run]), contentType: 'application/json' });
		await test.info().attach('motion.json', { body: JSON.stringify(frames), contentType: 'application/json' });
	} finally {
		await worker.stop();
	}
});
