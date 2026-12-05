// #2558 (D-44 `tvDimLate` on the new TV), previewed, in a real room: at late night the TV is dimmer and slower (the
// late tokens: glow strength, hum, room spill, back wall) while "Dim at late night" is on, its default. A phone turning
// it off makes the TV keep peak's at once, still in late night's colours; on again, the dim comes back.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const FRAME = '[data-tv-root]';

/** What the TV draws with, read off its root, and the token values a phase would give it (from the page's :root). */
const look = (tv: Page) =>
	tv.evaluate((sel) => {
		const frame = getComputedStyle(document.querySelector(sel)!);
		const root = getComputedStyle(document.documentElement);
		const v = (s: CSSStyleDeclaration, k: string) => s.getPropertyValue(k).trim();
		return {
			phase: document.querySelector(sel)!.getAttribute('data-phase'),
			glow: v(frame, '--enc-phase-glow-strength'),
			hum: v(frame, '--enc-phase-hum'),
			bg: getComputedStyle(document.querySelector(`${sel} .backdrop`)!).backgroundColor,
			accent: v(frame, '--enc-phase-accent'),
			peak: { glow: v(root, '--enc-phase-peak-glow-strength'), hum: v(root, '--enc-phase-peak-hum') },
			late: {
				glow: v(root, '--enc-phase-late-glow-strength'),
				hum: v(root, '--enc-phase-late-hum'),
				accent: v(root, '--enc-phase-late-accent')
			}
		};
	}, FRAME);

/** A colour the page resolves, as the backdrop would paint it. */
const paint = (tv: Page, token: string) =>
	tv.evaluate((t) => {
		const el = document.createElement('div');
		el.style.background = `var(${t})`;
		document.body.append(el);
		const c = getComputedStyle(el).backgroundColor;
		el.remove();
		return c;
	}, token);

test('late night: dimmer by default; "Dim at late night" off keeps peak\'s glow, hum and back wall at once', async ({
	browser,
	world
}) => {
	const sam = await world.openPhone('Sam');
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	try {
		const tv = await ctx.newPage();
		await tv.goto('/tv?ui=next');
		await expect(tv.locator(FRAME)).toBeVisible();
		expect((await sam.request.put('/api/room/phase', { data: { phase: 'late' } })).ok()).toBe(true);
		await expect(tv.locator(FRAME)).toHaveAttribute('data-phase', 'late');
		const peakBg = await paint(tv, '--enc-phase-peak-bg');
		const lateBg = await paint(tv, '--enc-phase-late-bg');
		expect(lateBg, 'the late back wall differs from peak (the premise)').not.toBe(peakBg);

		// On, the default: the late tokens as they are.
		let now = await look(tv);
		expect(now.glow).toBe(now.late.glow);
		expect(now.hum).toBe(now.late.hum);
		expect(now.bg).toBe(lateBg);
		const shot = (name: string) =>
			process.env.DIM_SHOTS ? tv.screenshot({ path: `${process.env.DIM_SHOTS}/${name}.png` }) : null;
		await shot('late-dim-on');

		// Off: peak's glow, hum and back wall, late night's colours.
		const save = (on: boolean) =>
			sam.request.put('/api/room/settings', { data: { patch: { tvDimLate: on } } }).then((r) => r.status());
		expect(await save(false)).toBe(200);
		await expect(tv.locator(FRAME)).toHaveAttribute('data-dim-late', 'off');
		now = await look(tv);
		expect(now.phase).toBe('late');
		expect(now.glow).toBe(now.peak.glow);
		expect(now.hum).toBe(now.peak.hum);
		expect(now.bg).toBe(peakBg);
		expect(now.accent).toBe(now.late.accent);
		await shot('late-dim-off');

		// On again: dimmed.
		expect(await save(true)).toBe(200);
		await expect(tv.locator(FRAME)).not.toHaveAttribute('data-dim-late', 'off');
		now = await look(tv);
		expect(now.glow).toBe(now.late.glow);
		expect(now.bg).toBe(lateBg);
	} finally {
		await ctx.close();
	}
});
