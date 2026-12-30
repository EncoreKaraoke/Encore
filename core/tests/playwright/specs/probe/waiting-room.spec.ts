// G-22 Waiting in a real room, previewed (DL-BLD-58): the cases that need the room's own ack or AR-31's guard, which
// the fixture room (flow/waiting.spec.ts) can't give. Zed sings, Yan is On deck, Sam waits 2nd, Xi waits behind.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toastSaying } from '../../world/toast';
import { en } from '$lib/copy/en';

const WAITING = '[data-turn-screen="waiting"]';
const LINE = '[data-region="line"]';

async function room(world: World, behind: boolean) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	const titles: Record<string, string> = {};
	for (const q of ['caroline', 'prayer', 'bohemian']) titles[q] = await readySong(world, sam, q);
	await queueReady(await world.openPhone('Zed'), 'caroline');
	await queueReady(await world.openPhone('Yan'), 'bohemian');
	await queueReady(sam, 'prayer');
	if (behind) await queueReady(await world.openPhone('Xi'), 'caroline');
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam, song: titles.prayer! };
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
	test('G-22-AT-08: Enter on Wait a turn says the new place with Undo; Tab reaches the Undo and Enter puts you back', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world, true);
		await sam.goto('/turn');
		const screen = sam.locator(WAITING);
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('2nd', { timeout: 15_000 });
		const later = screen.getByRole('button', { name: 'Wait a turn' });
		await later.focus();
		await sam.keyboard.press('Enter');
		const moved = toastSaying(sam, en.toast.mineLater(3));
		await expect(moved).toBeVisible({ timeout: 10_000 });
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('3rd');
		const undo = moved.getByRole('button', { name: 'Undo' });
		// The toast's Undo is a Tab stop from where the focus is (S-05).
		for (let i = 0; i < 12 && !(await undo.evaluate((el) => el === document.activeElement)); i++)
			await sam.keyboard.press('Tab');
		await expect(undo).toBeFocused();
		await sam.keyboard.press('Enter');
		await expect(screen.getByRole('heading', { level: 1 })).toHaveText('2nd', { timeout: 10_000 });
		await worker.stop();
	});

	test('G-22-AT-04 (QA-11): Back onto a /turn entry after your only song left the line lands on Discover', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, song } = await room(world, false);
		await sam.goto('/you');
		await follow(sam, '/turn');
		await expect(sam.locator(WAITING).getByRole('heading', { level: 1 })).toHaveText('2nd', { timeout: 15_000 });
		await follow(sam, '/you');
		// Sam's song comes out of the line from Now (ENC-NGBE-090), a pushed entry of its own.
		await sam.locator('[data-region="nowbar"] .handle').click();
		await expect(sam).toHaveURL(/\/now$/);
		const mine = sam.locator(`${LINE} [data-line-row]`).filter({ hasText: song });
		await mine.locator('button[aria-haspopup="menu"]').click();
		await sam.getByRole('menuitem', { name: en.line.menuRemove }).click();
		await expect(mine).toHaveCount(0);
		await sam.goBack();
		await sam.waitForURL((u) => u.pathname === '/you');
		// The stale entry: no turn left, so it is replaced with Discover.
		await sam.goBack();
		await sam.waitForURL((u) => u.pathname === '/', { timeout: 10_000 });
		await expect(sam.locator('[data-turn-screen]')).toHaveCount(0);
		await worker.stop();
	});
});
