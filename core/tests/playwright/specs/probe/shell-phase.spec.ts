// ENC-SHELL-004 (01 AR-40) on a real build: a `room.patch {phase}` sets <html data-phase> on a new screen and the
// phone fades the phase colours (phase.css) in 320 ms or less; with reduced motion it swaps at once.
// shortcut: /search is the stand-in new screen until G-06 switches (route-groups.spec.ts).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

type Run = { prop: string; ms: number };
/** Records every transition <html> runs: its property and its duration. */
const recordFades = (page: Page) =>
	page.addInitScript(() => {
		const w = window as unknown as { __fades: Run[] };
		w.__fades = [];
		addEventListener('transitionrun', (e: TransitionEvent) => {
			if (e.target !== document.documentElement) return;
			const run = document.documentElement
				.getAnimations()
				.find((a) => (a as CSSTransition).transitionProperty === e.propertyName);
			w.__fades.push({ prop: e.propertyName, ms: Number(run?.effect?.getTiming().duration ?? -1) });
		});
	});

const phaseNow = (page: Page) => page.evaluate(() => document.documentElement.dataset.phase);
const fades = (page: Page) => page.evaluate(() => (window as unknown as { __fades: Run[] }).__fades);
const other = (p: string | undefined) => (p === 'late' ? 'warmup' : 'late');

async function openSearch(page: Page) {
	await page.goto('/search');
	await expect(page.locator('[data-stand-in="search"]')).toBeVisible();
	await expect.poll(() => phaseNow(page)).toMatch(/^(warmup|peak|late)$/);
	await page.waitForTimeout(500);
	await page.evaluate(() => ((window as unknown as { __fades: Run[] }).__fades = []));
}

async function changePhase(page: Page) {
	const to = other(await phaseNow(page));
	const res = await page.request.put('/api/room/phase', { data: { phase: to } });
	expect(res.status(), await res.text()).toBe(200);
	await expect.poll(() => phaseNow(page)).toBe(to);
	await page.waitForTimeout(500);
}

test('AR-40: a phase change sets <html data-phase> and fades the phase colours in 320 ms or less', async ({
	world
}) => {
	const page = await world.openPhone('Ana');
	await recordFades(page);
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await openSearch(page);
	await changePhase(page);

	const runs = await fades(page);
	expect(runs.map((r) => r.prop)).toEqual(expect.arrayContaining(['--enc-phase-bg', '--enc-phase-room-glow']));
	for (const r of runs) {
		expect(r.ms, r.prop).toBeGreaterThan(0);
		expect(r.ms, r.prop).toBeLessThanOrEqual(320);
	}
});

test('AR-40: with reduced motion the phase swaps at once, with no fade', async ({ world }) => {
	const page = await world.openPhone('Bo');
	await recordFades(page);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openSearch(page);
	await changePhase(page);
	expect(await fades(page)).toEqual([]);
});
