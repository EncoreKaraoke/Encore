/*
 * BACKING VOCALS LOOK LIKE BACKING VOCALS (proposal 48, PR 2, docs/FRONTEND.md#the-lyrics-reel).
 *
 * A word the worker labelled `aside` and a row it labelled `echo` render at 0.78 of the row's type and 72% alpha, in
 * place: the aside is still lit when it is sung, and an echo row that is current is never the big line. Read off the
 * gallery's backing-vocal cards. `BACKING_SHOTS=<dir>` writes each card at 1920.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { startGallery, type Gallery } from '../../world/gallery';
import type { Page } from '@playwright/test';

const SHOTS = process.env.BACKING_SHOTS;
let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery();
});
test.afterAll(async () => gallery?.stop());

/** Each word of the card's current row: its text, classes, font size and opacity. */
const current = (page: Page, card: string) =>
	page.locator(`[data-testid="backing-${card}"] .row.current .word`).evaluateAll((els) =>
		els.map((e) => {
			const s = getComputedStyle(e);
			return {
				text: e.textContent!.trim(),
				aside: e.classList.contains('aside'),
				active: e.classList.contains('active'),
				size: parseFloat(s.fontSize),
				opacity: parseFloat(s.opacity)
			};
		})
	);

test('an aside is smaller and dimmer in place, and still lit when it is sung', async ({ page }) => {
	await page.setViewportSize({ width: 1920, height: 1080 });
	await gallery.open(page, '/components', '[data-testid="backing-lead"] .row.current');
	const lead = await current(page, 'lead');
	expect(lead.map((w) => w.text)).toEqual(['Hold', 'me', '(hold', 'me)', 'through', 'the', 'night']);
	const big = lead.find((w) => w.text === 'Hold')!;
	for (const w of lead.filter((x) => x.aside)) {
		expect(w.size / big.size).toBeCloseTo(0.78, 2);
		expect(w.opacity).toBeCloseTo(0.72, 2);
	}
	expect(lead.filter((w) => w.aside).map((w) => w.text)).toEqual(['(hold', 'me)']);
	expect(lead.find((w) => w.active)?.text).toBe('through');
	// The aside's own moment: it is the lit word, at its smaller size.
	const sung = await current(page, 'aside');
	expect(sung.find((w) => w.active)).toMatchObject({ text: '(hold', aside: true });
	if (SHOTS) {
		mkdirSync(SHOTS, { recursive: true });
		for (const c of ['lead', 'aside', 'echo'])
			await page.locator(`[data-testid="backing-${c}"]`).screenshot({ path: join(SHOTS, `tv-backing-${c}.png`) });
	}
});

test('a current echo row is never the big line', async ({ page }) => {
	await page.setViewportSize({ width: 1920, height: 1080 });
	await gallery.open(page, '/components', '[data-testid="backing-echo"] .row.current');
	const rows = await page.locator('[data-testid="backing-echo"] .row').evaluateAll((els) =>
		els.map((e) => ({
			echo: e.classList.contains('echo'),
			current: e.classList.contains('current'),
			size: parseFloat(getComputedStyle(e).fontSize)
		}))
	);
	const now = rows.find((r) => r.current)!;
	const lead = rows.find((r) => !r.echo)!;
	expect(now.echo).toBe(true);
	expect(now.size / lead.size).toBeCloseTo(0.78, 2);
});
