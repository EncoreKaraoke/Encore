// ENC-NGNOW-005 (now.md yoursong-*) in a real room, previewed (DL-BLD-58): the cases that need the room's own ack, which
// the fixture room (flow/your-song.spec.ts) can't give. Zed sings a long song, Sam is next, Kai behind him; Sam's own
// row on Now pushes Your song.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toastSaying } from '../../world/toast';
import { en } from '$lib/copy/en';

const PAGE = '[data-region="push-page"]';
type Cmd = { op: { op: string; turnId?: string; keyShift?: number } };

async function room(world: World) {
	const worker = await startFakeWorker(world, { seconds: 240 });
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	await queueReady(await world.openPhone('Zed'), 'caroline');
	await queueReady(sam, 'prayer');
	await queueReady(await world.openPhone('Kai'), 'bohemian');
	const cmds: Cmd[] = [];
	sam.on('websocket', (ws) => {
		if (!ws.url().includes('role=phone')) return;
		ws.on('framesent', (f) => {
			try {
				const m = JSON.parse(String(f.payload)) as { t?: string };
				if (m.t === 'cmd') cmds.push(m as never);
			} catch {
				// not JSON
			}
		});
	});
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam, cmds };
}

/** From Now, Sam's own title in the line pushes Your song; on the canvas, from the Line pane over Discover. */
async function openYourSong(sam: Page, from = '/now') {
	await sam.goto(from);
	await sam
		.getByRole('link', { name: /^Your song, / })
		.filter({ visible: true })
		.first()
		.click({ timeout: 15_000 });
	await expect(sam).toHaveURL(/\/you\/song\//);
	await expect(sam.locator(PAGE).getByRole('heading', { level: 1 })).toBeVisible();
}

test.describe('previewed', () => {
	test('AT-NOW-12: Key on Your song holds "Saved for when your song plays" for that queued song', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await openYourSong(sam);
		const page = sam.locator(PAGE);
		await expect(page.getByText(en.nowbar.youreNext)).toBeVisible();
		const key = page.getByRole('group', { name: en.turn.sound.key });
		await key.getByRole('button', { name: en.turn.key.up }).click();
		await expect(toastSaying(sam, en.turn.yours.saved)).toBeVisible({ timeout: 10_000 });
		expect(cmds.filter((c) => c.op.op === 'turn.prefs').map((c) => c.op.keyShift)).toEqual([1]);
		// Held by the room: a fresh load reads +1 back for the queued turn.
		await sam.reload();
		await expect(sam.locator(PAGE).getByRole('group', { name: en.turn.sound.key })).toContainText(
			en.turn.key.value(1),
			{ timeout: 15_000 }
		);
		await worker.stop();
	});

	test('AT-NOW-11: Remove from the line takes the song out and the toast offers Undo', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await openYourSong(sam);
		// The heading is the You tag, then the title.
		const title = ((await sam.locator(PAGE).locator('h1').textContent()) ?? '').replace(en.singer.you, '').trim();
		await sam.locator(PAGE).getByRole('button', { name: en.line.menuRemoveFromLine }).click();
		await expect(sam).not.toHaveURL(/\/you\/song\//);
		await expect(toastSaying(sam, en.toast.mineRemoved(title))).toBeVisible({ timeout: 10_000 });
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => cmds.filter((c) => c.op.op === 'line.undo').length).toBe(1);
		await expect(sam.getByRole('link', { name: en.turn.yours.open(title) })).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	// ENC-NGW-008 (wide.md spot-yoursong; AT-W-24): the canvas's Your song page sets Key and Guide ahead, then Range.
	test('AT-W-24: on the canvas Your song is a centre page with Key, Guide and Range, then its actions', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await sam.setViewportSize({ width: 1180, height: 820 });
		await openYourSong(sam, '/');
		await expect(sam.locator('[data-centre-page]')).toBeVisible();
		const page = sam.locator(PAGE);
		const s = en.turn.sound;
		await expect(page.getByRole('group', { name: s.key })).toBeVisible();
		await expect(page.getByRole('group', { name: s.guideShort })).toBeVisible();
		// The fake worker's profile gives the song a range, so the row shows (none would be no row, AT-BE-11).
		const range = page.locator('[data-now-range]');
		await expect(range).toBeVisible();
		await expect(range).toHaveAccessibleName(/^Range /);
		// Range comes before the actions, as r6 draws it.
		const above = await range.evaluate(
			(el) =>
				!!(
					el.compareDocumentPosition(document.querySelector('[data-region="your-song-actions"]')!) &
					Node.DOCUMENT_POSITION_FOLLOWING
				)
		);
		expect(above).toBe(true);
		await worker.stop();
	});

	// ENC-NGW-008 (wide.md yoursong-remove, yoursong-leave; AT-W-24): on the canvas Remove and Leave ask in place.
	test('AT-W-24: on the canvas Remove asks in place; Cancel puts the row back, Remove takes the song out', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await sam.setViewportSize({ width: 1180, height: 820 });
		await openYourSong(sam, '/');
		const page = sam.locator(PAGE);
		const title = ((await page.locator('h1[data-song-meta]').textContent()) ?? '').replace(en.singer.you, '').trim();
		const remove = page.getByRole('button', { name: en.line.menuRemoveFromLine });
		await remove.click();
		const ask = page.getByRole('group', { name: en.turn.yours.removeAsk(title) });
		await expect(ask).toBeVisible();
		await expect(remove).toHaveCount(0);
		await ask.locator('[data-cancel]').click();
		await expect(ask).toHaveCount(0);
		await expect(remove).toBeVisible();
		expect(cmds.filter((c) => c.op.op === 'line.remove')).toHaveLength(0);

		await remove.click();
		await ask.getByRole('button', { name: en.line.menuRemove, exact: true }).click();
		await expect(sam).not.toHaveURL(/\/you\/song\//, { timeout: 10_000 });
		expect(cmds.filter((c) => c.op.op === 'line.remove')).toHaveLength(1);
		await expect(toastSaying(sam, en.toast.mineRemoved(title))).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	test('AT-W-24: on the canvas Leave the line asks in place, and yes steps you out with your songs kept', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await sam.setViewportSize({ width: 1180, height: 820 });
		await openYourSong(sam, '/');
		const page = sam.locator(PAGE);
		const leave = page.getByRole('button', { name: new RegExp(`^${en.turn.leave}`) });
		await leave.click();
		const ask = page.getByRole('group', { name: en.turn.yours.leaveAsk });
		await ask.locator('[data-cancel]').click();
		await expect(leave).toBeVisible();
		await leave.click();
		await ask.getByRole('button', { name: en.turn.yours.leaveYes, exact: true }).click();
		await expect.poll(() => cmds.filter((c) => c.op.op === 'line.step-out').length).toBe(1);
		await expect(toastSaying(sam, en.toast.leftLine)).toBeVisible({ timeout: 10_000 });
		// Out of the line the row goes, and the page stays.
		await expect(leave).toHaveCount(0, { timeout: 10_000 });
		await expect(sam).toHaveURL(/\/you\/song\//);
		await worker.stop();
	});
});
