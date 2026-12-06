// ENC-QA-014 (#2155): flow 11 · Night phase transitions, step by step on its diagram (EncoreUI-Assets
// flows/11-night-phases.md), on an ENCORE_FIXTURES=1 build, on a 390 phone and a 1280 laptop. Each phase (the
// fixture's `phase=` override) restyles the phone (`<html data-phase>`, Discover's sign) and, between songs, the TV
// shows its card (T-09). The host picks a phase on Night phases (C-07): the pick goes to the real room as manual.
// Not here: the host's "Turn it up? Switch to Peak" prompt on the Now bar and its 1-minute default (no fixture state
// for a pending switch), and Reduced motion's colour-only change.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom } from '../../world/flow-room';
import { en } from '$lib/copy/en';
import { t as tvEn } from '$lib/copy/en-tv';

const QUICK = { timeout: 5_000 };
const VIEWPORTS = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } };
const PHASES = ['warmup', 'peak', 'late'] as const;
const CARD = tvEn.tv.t09;

async function sam(
	room: FlowRoom,
	path: string,
	size: { width: number; height: number }
): Promise<{ page: Page; tv: Page }> {
	const { guest, tv } = await room.open('theo', { guest: path, host: '/search', tv: '/tv' });
	await guest.page.setViewportSize(size);
	return { page: guest.page, tv: tv.page };
}

for (const [vp, size] of Object.entries(VIEWPORTS)) {
	test.describe(vp, () => {
		test(`Flow 11 · Warm-up → Peak → Late night: the phone restyles and the TV shows each phase's card (${vp})`, async ({
			room
		}) => {
			const { page, tv } = await sam(room, '/', size);
			for (const phase of PHASES) {
				await room.load('theo', undefined, { phase });
				await expect(page.locator('html')).toHaveAttribute('data-phase', phase, QUICK);
				await expectScreen(page, 'G-05');
				await expect(page.locator('[data-region="discover"] .sign[data-phase]')).toHaveText(
					en.discover.sign[phase],
					QUICK
				);
				// The change lands between songs: the TV's card for it, with who is up next.
				await room.load('theo', `T-09/${phase}`);
				await expectScreen(tv, 'T-09');
				const card = tv.locator('[data-screen="T-09"]');
				const words: { word?: string; sub: string } = CARD[phase];
				await expect(card).toContainText(words.sub, QUICK);
				if (words.word) await expect(card).toContainText(words.word, QUICK);
				await expect(card).toContainText(CARD.upNext, QUICK);
			}
		});

		test(`Flow 11 · Night phases: the host picks Late night, which turns the automatic switch off (${vp})`, async ({
			room
		}) => {
			const { page } = await sam(room, '/room/phases', size);
			await room.load('theo', undefined, { phase: 'peak' });
			await expectScreen(page, 'C-07');
			const now = page.locator('[data-region="phase-now"]');
			await expect(now).toContainText('Peak', QUICK);
			await expect(page.getByText('Picking one turns the automatic switch off.')).toBeVisible(QUICK);
			const put = page.waitForRequest((r) => r.url().endsWith('/api/room/phase') && r.method() === 'PUT');
			await page
				.locator('[data-region="phase-pick"]')
				.getByRole('button', { name: /^Late night/ })
				.click();
			expect((await put).postDataJSON()).toEqual({ phase: 'late', mode: 'manual' });
			// The real room took it; the fixture's late night is the state it leads to.
			await room.load('theo', undefined, { phase: 'late' });
			await expect(now).toContainText('Late night', QUICK);
			await expect(page.locator('html')).toHaveAttribute('data-phase', 'late', QUICK);
		});
	});
}
