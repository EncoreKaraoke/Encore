// #3901: a tab whose session becomes another singer redials, and is sent that singer's room whole. Before, its hello
// carried the old singer's epoch and rev, so the server sent only what changed since: Maya's songs kept reading as
// "Added" on the phone that was now Theo's.
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { joinData } from '../../world/join';
import { en } from '$lib/copy/en';

// Media for the PR, only when asked for: `P3901_SHOTS=/dir`.
const SHOTS = process.env.P3901_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = async (p: Page, name: string) => {
	if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` });
};

// The Room tab's avatar to Profile (ENC-NGSH-001), naming you: the canvas pin's chip, or the phone hero's bubble
// (ENC-NGRM-001), whose name is for screen readers.
const youChip = (p: Page, name: string) =>
	p
		.locator(`${SEL.discover} :is(a.you, a.av)`, { hasText: name })
		.and(p.getByRole('link', { name: en.nav.profile, exact: true }));

test("a tab another session makes Theo stops showing Maya's songs as Added", async ({ browser, world }) => {
	test.setTimeout(150_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: world.baseURL });
	try {
		const a = await context.newPage();
		await world.joinAs(a, 'Maya');
		for (const q of ['caroline', 'prayer', 'believin']) await readySong(world, a, q);
		// Caroline takes the stage; Prayer waits in the line as Maya's turn.
		await queueReady(a, 'caroline');
		await queueReady(a, 'prayer');
		await a.goto('/');
		const prayer = a
			.locator('[data-song-card]', { hasText: /prayer/i })
			.first()
			.locator('button[data-kind]');
		await expect(prayer).toHaveAttribute('data-kind', 'mine', { timeout: 15_000 });
		await shot(a, '1-maya');

		// The same browser joins as Theo over its own request API, and tab A comes to the front and redials.
		const join = await context.request.post('/api/join', { data: joinData(world.code, 'Theo') });
		expect(join.status()).toBe(200);
		await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect(youChip(a, 'Theo')).toBeVisible({ timeout: 10_000 });
		try {
			await expect(prayer).toHaveAttribute('data-kind', 'add', { timeout: 10_000 });
		} finally {
			// Taken either way, so a red run shows what Theo saw.
			await shot(a, '2-theo');
		}
	} finally {
		await context.close();
		await worker.stop();
	}
});
