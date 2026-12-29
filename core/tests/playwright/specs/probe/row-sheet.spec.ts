// ENC-LINE-307 (H-07 §5-§6; AR-33, C-SHT-02): the deep link's row sheet, `/line?row=<turnId>`, on a real build,
// previewed (DL-BLD-58), in a real room: Zed sings, Yan is On deck, Sam and Xi wait.
// shortcut: no fixtures run in this build, so the locked sheet (AT-08) and the `?at=` parity (AT-04) land with the
// fixture-backed probes.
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
	await queueReady(await world.openPhone('Xi'), 'caroline');
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam };
}

const rows = (page: Page) => page.locator(`${LINE} [data-line-row]`);
/** On Now's line your own row says You in a tag (`.you`) instead of its name (ENC-NGNOW-003). */
const rowOf = (page: Page, name: string) => rows(page).filter({ has: page.locator('.n, .you', { hasText: name }) });

/** The turn id and song title of `name`'s row, read off The line: the handle pushes Now (ENC-NGBE-090). */
async function turnOf(page: Page, name: string): Promise<{ id: string; title: string }> {
	await page.goto('/');
	await page.locator('[data-region="nowbar"] .handle').click();
	await expect(rows(page)).toHaveCount(3);
	const row = rowOf(page, name);
	return { id: (await row.getAttribute('data-line-row'))!, title: (await row.locator('b').innerText()).trim() };
}

test.describe('previewed', () => {
	test("H-07-AT-03, §5: a cold /line?row= opens Xi's row sheet over Now; Back closes it and leaves Now's line", async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		const xi = await turnOf(sam, 'Xi');
		await sam.goto(`/line?row=${xi.id}`);
		const sheet = sam.getByRole('dialog', { name: xi.title });
		await expect(sheet).toBeVisible({ timeout: 10_000 });
		await expect(sheet).toContainText(en.line.sheetPlace(3));
		await expect(sheet.getByRole('button')).toContainText([
			en.line.menuPlayNext,
			en.line.sheetRemove,
			en.line.sheetRemovePerson
		]);
		await expect(sheet.getByRole('button', { name: en.line.sheetRemovePersonAria('Xi') })).toBeVisible();
		// #5156 (SC 2.5.3): the name starts with the words on the button.
		await expect(sheet.getByRole('button', { name: /^Remove from room: Xi$/ })).toHaveText(en.line.sheetRemovePerson);
		await expect(sheet).not.toContainText(en.line.sheetOwn);
		await sam.goBack();
		await expect(sheet).toHaveCount(0);
		await expect(sam.locator(LINE)).toBeVisible();
		await expect(sam).toHaveURL(/\/line$/);
		await worker.stop();
	});

	test('H-07 §6: Play next from the sheet closes it, and the toast says where the song lands', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		const xi = await turnOf(sam, 'Xi');
		await sam.goto(`/line?row=${xi.id}`);
		const sheet = sam.getByRole('dialog', { name: xi.title });
		await sheet.getByRole('button', { name: en.line.menuPlayNext }).click();
		await expect(sheet).toHaveCount(0);
		await expect(toast(sam).getByText(en.toast.playsAfter(xi.title, 'Yan'))).toBeVisible({ timeout: 10_000 });
		await expect(rows(sam).nth(1)).toContainText('Xi');
		await worker.stop();
	});

	test('H-07 §5: your own row sheet says so and has no person button', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		// Your own row says You (R2-12).
		const own = await turnOf(sam, en.singer.you);
		await sam.goto(`/line?row=${own.id}`);
		const sheet = sam.getByRole('dialog', { name: own.title });
		await expect(sheet).toContainText(en.line.sheetOwn);
		await expect(sheet.getByRole('button', { name: /from the room/ })).toHaveCount(0);
		await worker.stop();
	});

	test('#5084: Remove person from the sheet keeps the row sheet, not the gone one, while the confirm is busy', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		const xi = await turnOf(sam, 'Xi');
		await sam.goto(`/line?row=${xi.id}`);
		const sheet = sam.getByRole('dialog', { name: xi.title });
		await sheet.getByRole('button', { name: en.line.sheetRemovePersonAria('Xi') }).click();
		const confirm = sam.getByRole('alertdialog', { name: en.line.rmPersonTitle('Xi') });
		await expect(confirm).toBeVisible({ timeout: 10_000 });
		let release = () => {};
		const held = new Promise<void>((r) => (release = r));
		await sam.route('**/api/room/people/*/remove', async (route) => {
			await held;
			await route.continue();
		});
		await confirm.getByRole('button', { name: en.line.menuRemove }).click();
		// The optimistic reorder has taken Xi's row out of the line; the sheet behind the confirm is still Xi's.
		await expect(rowOf(sam, 'Xi')).toHaveCount(0);
		await expect(sam.getByRole('dialog', { name: en.line.sheetGone })).toHaveCount(0);
		release();
		await expect(toast(sam).getByText(en.toast.removedPerson('Xi'))).toBeVisible({ timeout: 10_000 });
		await expect(sheet).toHaveCount(0);
		await expect(sam.getByRole('dialog', { name: en.line.sheetGone })).toHaveCount(0);
		await worker.stop();
	});

	test('H-07-AT-11: /line?row=nope is the gone state, and Back to the line closes it', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await sam.goto('/line?row=nope');
		const sheet = sam.getByRole('dialog', { name: en.line.sheetGone });
		await expect(sheet.getByRole('button', { name: en.line.sheetBack })).toBeVisible({ timeout: 10_000 });
		await sheet.getByRole('button', { name: en.line.sheetBack }).click();
		await expect(sheet).toHaveCount(0);
		await expect(sam.locator(LINE)).toBeVisible();
		await worker.stop();
	});

	// The PR's frames: H07_SHOTS=<dir> writes them; any other run skips this.
	test("frames: Xi's row sheet at 390 and 320, and the gone state", async ({ world }) => {
		const dir = process.env.H07_SHOTS;
		test.skip(!dir, 'H07_SHOTS not set');
		test.setTimeout(300_000);
		const { worker, sam } = await room(world);
		const xi = await turnOf(sam, 'Xi');
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await sam.goto(`/line?row=${xi.id}`);
			await expect(sam.getByRole('dialog', { name: xi.title })).toBeVisible({ timeout: 10_000 });
			await sam.waitForTimeout(500);
			await sam.screenshot({ path: `${dir}/sheet-${width}.png` });
		}
		await sam.setViewportSize({ width: 390, height: 844 });
		await sam.goto('/line?row=nope');
		await expect(sam.getByRole('dialog', { name: en.line.sheetGone })).toBeVisible({ timeout: 10_000 });
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/gone-390.png` });
		await worker.stop();
	});
});
