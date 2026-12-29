// ENC-LINE-307 (H-07; D-24, AR-30, AR-34, R3-10): the row menu's Remove {name} from the room… on someone else's row,
// its S-06 confirm and Undo, on a real build, previewed (DL-BLD-58), in a real room: Zed sings, Yan is On deck, Sam
// and Xi wait. Play next is room-controls-line.spec.ts's (H-07-AT-06).
// shortcut: no fixtures run in this build, so the `?at=` / `?state=` cases (AT-01, AT-02, AT-04, AT-05, AT-08) land with
// the fixture-backed probes; the deep-link row sheet (`/line?row=`, AT-03, AT-11) is its own follow-up.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { stagePaused } from './audio-probe-support';
import { en } from '$lib/copy/en';

const LINE = '[data-region="line"]';

async function room(world: World) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	await stagePaused(await world.openPhone('Zed'), 'caroline');
	await queueReady(await world.openPhone('Yan'), 'bohemian');
	await queueReady(sam, 'prayer');
	const xi = await world.openPhone('Xi');
	await queueReady(xi, 'caroline');
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam, xi };
}

const rows = (page: Page) => page.locator(`${LINE} [data-line-row]`);
// On Now your own row's second line is how far off it is, with You in its tag (`.you`), not a name.
const rowOf = (page: Page, name: string) => rows(page).filter({ has: page.locator('.n, .you', { hasText: name }) });

/** ENC-NGBE-090: the phone has no drawer; the mini-player pushes Now, whose line is the whole line. */
async function openLine(page: Page) {
	await page.goto('/');
	await page.locator('[data-region="nowbar"] .handle').click();
	await expect(page.locator('[data-region="now-page"]')).toBeVisible();
	await expect(page.locator(LINE)).toBeVisible();
	await expect(rows(page)).toHaveCount(3);
}

test.describe('previewed', () => {
	test('H-07-AT-07: Remove Xi from the room: confirm, the toast with the TV line, Xi lands on Removed, Undo brings Xi back', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, xi } = await room(world);
		await xi.goto('/');
		await openLine(sam);
		await rowOf(sam, 'Xi').locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuRemovePerson('Xi') }).click();
		const confirm = sam.getByRole('alertdialog', { name: en.line.rmPersonTitle('Xi') });
		await expect(confirm).toBeVisible();
		await confirm.getByRole('button', { name: en.line.menuRemove }).click();
		await expect(toast(sam).getByText(en.toast.removedPerson('Xi'))).toBeVisible({ timeout: 10_000 });
		await expect(toast(sam).getByText(en.toast.onTv(en.notice.person({ by: 'Sam', name: 'Xi' })))).toBeVisible();
		await expect(rowOf(sam, 'Xi')).toHaveCount(0);
		// AR-30: Xi's phone is told, on S-08.
		await expect(xi).toHaveURL(/\/removed$/, { timeout: 10_000 });
		await expect(xi.getByText(en.state.removed.body('Sam'))).toBeVisible();
		// D-24: Undo within the toast puts Xi and Xi's song back.
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect(rowOf(sam, 'Xi')).toHaveCount(1, { timeout: 10_000 });
		await worker.stop();
	});

	test('H-07-AT-09, §5: the person item is last, under a divider; Enter opens the confirm, Esc closes it', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openLine(sam);
		const more = rowOf(sam, 'Xi').locator('button.more');
		await more.focus();
		await sam.keyboard.press('Enter');
		const menu = sam.locator('[role="menu"]');
		await expect(menu.getByRole('menuitem')).toHaveText([
			en.line.menuPlayNext,
			en.line.menuRemoveFromLine,
			en.line.menuRemovePerson('Xi')
		]);
		await expect(menu.locator('hr')).toHaveCount(1);
		await expect(menu.getByRole('menuitem').nth(0)).toBeFocused();
		for (const key of ['ArrowDown', 'ArrowDown']) await sam.keyboard.press(key);
		await expect(menu.getByRole('menuitem').nth(2)).toBeFocused();
		await sam.keyboard.press('Enter');
		const confirm = sam.getByRole('alertdialog', { name: en.line.rmPersonTitle('Xi') });
		await expect(confirm).toBeVisible();
		await sam.keyboard.press('Escape');
		await expect(confirm).toHaveCount(0);
		await expect(rowOf(sam, 'Xi')).toHaveCount(1);
		// Your own row (it says You, R2-12) has no person item.
		await rowOf(sam, en.singer.you).locator('button.more').click();
		await expect(sam.getByRole('menuitem', { name: /from the room/ })).toHaveCount(0);
		await worker.stop();
	});

	test('#4989 S-06 §6: Remove Xi confirmed takes Xi’s ⋯ away, so focus goes to a heading of the line, not the page', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openLine(sam);
		await rowOf(sam, 'Xi').locator('button.more').focus();
		await sam.keyboard.press('Enter');
		for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) await sam.keyboard.press(key);
		const confirm = sam.getByRole('alertdialog', { name: en.line.rmPersonTitle('Xi') });
		await confirm.getByRole('button', { name: en.line.menuRemove }).click();
		await expect(confirm).toHaveCount(0, { timeout: 10_000 });
		await expect(rowOf(sam, 'Xi')).toHaveCount(0, { timeout: 10_000 });
		// On Now the round labels are the line's headings (now.md §6), so the nearest one over Xi's row takes focus.
		await expect
			.poll(() =>
				sam.evaluate(() => {
					const a = document.activeElement;
					return a?.matches('h1, h2, h3, h4') && a.closest('[data-region="line"]') ? a.textContent?.trim() : null;
				})
			)
			.toBeTruthy();
		await worker.stop();
	});

	// The PR's frames: H07_SHOTS=<dir> writes them; any other run skips this.
	test("frames: Xi's ⋯ with the person item at 390 and 320, and its confirm", async ({ world }) => {
		const dir = process.env.H07_SHOTS;
		test.skip(!dir, 'H07_SHOTS not set');
		test.setTimeout(300_000);
		const { worker, sam } = await room(world);
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openLine(sam);
			await rowOf(sam, 'Xi').locator('button.more').click();
			await sam.locator('[role="menu"]').scrollIntoViewIfNeeded();
			await sam.waitForTimeout(500);
			await sam.screenshot({ path: `${dir}/menu-${width}.png` });
			await sam.keyboard.press('Escape');
		}
		await sam.setViewportSize({ width: 390, height: 844 });
		await rowOf(sam, 'Xi').locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuRemovePerson('Xi') }).click();
		await expect(sam.getByRole('alertdialog')).toBeVisible();
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/confirm-390.png` });
		await worker.stop();
	});
});
