// G-24 You're up in a real room, previewed (DL-BLD-58): the room's own `turn.you-up` and two phones on one turn, which
// the fixture room (flow/youre-up.spec.ts) can't give. "Tap only" (autoStartSec 0), so the intro holds until Start, and
// a TV that says it shows the intro (D-37, as tv-intro-live.spec.ts).
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong, transportTap } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { gateSocket } from '../../world/socket-gate';
import { en } from '$lib/copy/en';

const UP = '[data-turn-screen="up"]';
const SINGING = '[data-turn-screen="singing"]';

async function tvOn(world: World, browser: import('@playwright/test').Browser) {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	await ctx.addInitScript(soundOn);
	await (await ctx.newPage()).goto('/tv?ui=next');
	return ctx;
}

/** A client-side move to `href`, as a tap on a link makes it (a push, the socket kept). */
async function follow(page: Page, href: string): Promise<void> {
	await page.evaluate((to) => {
		const a = Object.assign(document.createElement('a'), { href: to, textContent: 'go' });
		document.querySelector('main')?.append(a);
		a.click();
	}, href);
	await page.waitForURL((u) => u.pathname === href);
}

test.describe('previewed', () => {
	test('G-24-AT-04: you-up on Discover replaces it with /turn; after the song, Find a song is Discover and Back is /search, never /turn', async ({
		world,
		browser
	}) => {
		test.setTimeout(240_000);
		const worker = await startFakeWorker(world, { seconds: 240 });
		const tv = await tvOn(world, browser);
		try {
			const zed = await world.openPhone('Zed');
			const res = await zed.request.put('/api/room/settings', { data: { patch: { autoStartSec: 0 } } });
			expect(res.status()).toBe(200);
			const sam = await world.openPhone('Sam');
			for (const q of ['caroline', 'prayer']) await readySong(world, sam, q);
			await queueReady(zed, 'caroline');
			await zed.goto('/turn');
			await zed.locator(UP).getByRole('button', { name: en.turn.up.start, exact: true }).click();
			await expect(zed.locator(SINGING)).toBeVisible({ timeout: 15_000 });
			// Sam adds from /search, then goes home: history [/search, /].
			await queueReady(sam, 'prayer');
			await follow(sam, '/');
			const length = await sam.evaluate(() => history.length);
			await transportTap(zed, 'skip');
			await sam.waitForURL((u) => u.pathname === '/turn', { timeout: 20_000 });
			const up = sam.locator(UP);
			await expect(up).toBeVisible();
			expect(await sam.evaluate(() => history.length), 'you-up replaced Discover').toBe(length);
			await up.getByRole('button', { name: en.turn.up.start, exact: true }).click();
			const singing = sam.locator(SINGING);
			await expect(singing).toBeVisible({ timeout: 15_000 });
			await singing.getByRole('button', { name: 'End song', exact: true }).click();
			await sam.getByRole('alertdialog').getByRole('button', { name: 'End my song' }).click();
			const after = sam.locator('[data-turn-screen="after"]');
			await expect(after).toBeVisible({ timeout: 15_000 });
			// The spec's "Find another song" is Find a song in the copy.
			await after.getByRole('button', { name: en.turn.after.findSong }).click();
			await sam.waitForURL((u) => u.pathname === '/');
			await sam.goBack();
			await sam.waitForURL((u) => u.pathname === '/search');
		} finally {
			await tv.close();
			await worker.stop();
		}
	});

	test('G-24-AT-16 (#5135): Sam on two phones; Start on both, both go to Singing, and the second phone’s stale Start shows no toast', async ({
		world,
		browser
	}) => {
		test.setTimeout(240_000);
		const worker = await startFakeWorker(world, { seconds: 240 });
		const tv = await tvOn(world, browser);
		try {
			const one = await world.openPhone('Sam');
			const res = await one.request.put('/api/room/settings', { data: { patch: { autoStartSec: 0 } } });
			expect(res.status()).toBe(200);
			const ctx = await browser.newContext({
				baseURL: world.baseURL,
				storageState: await one.context().storageState(),
				viewport: { width: 390, height: 844 }
			});
			const two = await ctx.newPage();
			// Phone two's room updates are held while phone one's Start plays, so its Start is still on screen to tap and
			// its Start goes out stale every run. Two clicks at once raced: phone one's play swapped two's You're up for
			// Singing between Playwright's stability check and its click, and the click then waited out the test.
			const gate = await gateSocket(two);
			await readySong(world, one, 'caroline');
			await two.goto('/turn');
			await one.goto('/search');
			await queueReady(one, 'caroline');
			for (const p of [one, two]) await expect(p.locator(UP)).toBeVisible({ timeout: 20_000 });
			gate.hold();
			await one.locator(UP).getByRole('button', { name: en.turn.up.start, exact: true }).click();
			await expect(one.locator(SINGING)).toBeVisible({ timeout: 15_000 });
			await two.locator(UP).getByRole('button', { name: en.turn.up.start, exact: true }).click();
			// Its answer is in before the room's update reaches it (`stale`, or ack if the server took it as the same Start).
			await expect.poll(() => gate.held.some((m) => /"t":"(ack|reject)"/.test(m)), { timeout: 15_000 }).toBe(true);
			gate.open();
			await expect(two.locator(SINGING)).toBeVisible({ timeout: 15_000 });
			for (const p of [one, two]) await expect(p.locator('[data-sonner-toast]')).toHaveCount(0);
			await ctx.close();
		} finally {
			await tv.close();
			await worker.stop();
		}
	});
});
