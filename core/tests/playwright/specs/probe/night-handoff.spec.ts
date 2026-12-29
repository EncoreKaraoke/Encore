// #5147, #5150: a night across screens, at 1280 — a host's skip and its Undo, with a duet guest On deck. What a
// single-screen probe can't see: what the other phones are told as the stage hands off and back.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { serverPlayback } from '../../world/playback';
import { en } from '$lib/copy/en';

test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: 45 })), { scope: 'test' }] });

const WIDE = { width: 1280, height: 800 };

/** Every toast this page shows, as it shows: a toast swapped in place or gone in a moment is still counted. */
const recordToasts = (page: Page) =>
	page.addInitScript(() => {
		const w = window as unknown as { __toasts: string[] };
		w.__toasts = [];
		new MutationObserver(() => {
			for (const n of document.querySelectorAll('[data-sonner-toast]')) {
				const text = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
				if (w.__toasts.at(-1) !== text) w.__toasts.push(text);
			}
		}).observe(document, { subtree: true, childList: true, characterData: true });
	});
const toastsOf = (page: Page) => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);
const onStage = async (baseURL: string) => (await serverPlayback(baseURL)).state.currentEntryId;

test('#5147, #5150, C-07-AT-12: a skip and its Undo tell the host nothing more, the duet guest’s turn is its own screen, and a pick mid-song says it waits', async ({
	world
}) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world, { seconds: 45 });
	try {
		const alex = await world.openPhone('Alex');
		await alex.setViewportSize(WIDE);
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		await world.openTv();
		const sam = await world.openPhone('Sam');
		const priya = await world.openPhone('Priya');
		for (const p of [alex, sam, priya]) await recordToasts(p);
		for (const p of [sam, priya]) await p.setViewportSize(WIDE);
		for (const q of ['caroline', 'prayer', 'bohemian', 'believin']) await readySong(world, alex, q);

		await queueReady(sam, 'caroline');
		await expect
			.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying, { timeout: 30_000 })
			.toBe(true);
		await queueReady(priya, 'prayer');
		await queueReady(alex, 'bohemian');
		// Sam asks Priya to sing believin with them; Priya says yes from the line, and is told so.
		await sam.goto('/');
		await sam
			.locator('[data-shelf="ready-tonight"] [data-song-card="tile"]', { hasText: /believin/i })
			.locator('.open')
			.click();
		await sam.locator('[data-region="sheet-foot"]').getByRole('button', { name: 'Sing together' }).click();
		// On the canvas Sing together pushes the Sing it with someone page (ENC-NGW-007); one tap on Priya asks.
		const who = sam.locator('[data-region="duet-page"]');
		await who.getByRole('button', { name: /^Priya/ }).click();
		await expect(who.locator('[data-region="duet-sent"]')).toBeVisible();
		await alex.goto('/now');
		await priya.goto('/line');
		const invite = priya.locator('[data-region="duet-invite-banner"]');
		await expect(invite).toContainText('Sam asked you to sing', { timeout: 15_000 });
		// Wide, the Line answers the invite in place (ENC-NGW-005).
		await invite.getByRole('button', { name: en.host.invite.accept }).click();
		const said = priya.locator('[data-sonner-toast]', { hasText: "You're singing dont-stop-believin with Sam" });
		await expect(said).toBeVisible();

		// Alex skips Sam's song while Priya's word is still up (a toast lives 5 s): Priya is up, and her turn is hers
		// alone, without the line's word (#5150). At 1280 her turn is the top band's, not a /turn page (ENC-NGW-004).
		const band = priya.locator('[data-region="band"]');
		const sams = await onStage(world.baseURL);
		await alex
			.locator('[data-now-card]')
			.getByRole('button', { name: en.host.control.skip.label, exact: true })
			.click();
		// Focus in the toast holds its timer (S-05 §5), so the Undo waits for the checks on Priya's phone.
		const undo = alex.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' });
		await undo.focus();
		await expect.poll(() => onStage(world.baseURL)).not.toBe(sams);
		await expect(band).toHaveAttribute('data-band', 'up', { timeout: 10_000 });
		// Soft, as each check below: one night, four findings, each read on its own.
		await expect.soft(said).toHaveCount(0, { timeout: 1_000 });

		// Alex's Undo puts Sam's song back: that is all it says, no "Too late" (#5147), no On deck bump it caused (#5150).
		const before = (await toastsOf(alex)).length;
		await undo.click({ timeout: 5_000 });
		await expect.poll(() => onStage(world.baseURL)).toBe(sams);
		await expect(band).toHaveAttribute('data-band', /^(next|prep)$/, { timeout: 10_000 });
		await alex.waitForTimeout(3_000);
		const after = (await toastsOf(alex)).slice(before);
		expect.soft(after.filter((s) => /Too late to undo/.test(s))).toEqual([]);
		expect.soft(after.filter((s) => /goes first/.test(s))).toEqual([]);
		// G-23's side-panel focus steal (#5150) was /turn's at 1280; the band changes shape in place, with no page
		// and no panel to take focus, so Priya is still on the line she was reading.
		await expect.soft(priya).toHaveURL(/\/line(\?|$)/);

		// C-07-AT-12, #5150 item 1: with Sam's song on, a pick waits for its end (D-22), and the toast says so, with no TV line.
		await alex.goto('/room/phases');
		await alex
			.locator('[data-screen="C-07"] [data-region="phase-pick"]')
			.getByRole('button', { name: /^Peak/ })
			.click();
		const later = alex.locator('[data-sonner-toast]', { hasText: 'The lights change after this song: Encore!' });
		await expect.soft(later).toBeVisible();
		await expect.soft(alex.locator('[data-sonner-toast]')).not.toContainText('On the TV');
	} finally {
		await worker.stop();
	}
});
