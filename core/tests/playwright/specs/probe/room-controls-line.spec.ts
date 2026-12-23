// ENC-LINE-306 (H-06; D-04, D-38, AR-22, AR-24): room controls on someone else's songs in The line, on a real build,
// previewed (DL-BLD-58), in a real room: Zed sings, Yan is On deck, Sam and Xi wait, Sam with a second song.
// shortcut: no fixtures run in this build, so the `?at=` / `?state=` matrix (AT-01, AT-02, AT-04, AT-05, AT-08) lands with
// the fixture-backed probes; `canFor`'s matrix is line.test.ts's (AT-13); a picking turn's row is enc-c6.spec.ts's.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { stagePaused } from './audio-probe-support';
import { en } from '$lib/copy/en';

const LINE = '[data-region="line"]';
type Cmd = { op: { op: string; turnId?: string } };

async function room(world: World) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	await stagePaused(await world.openPhone('Zed'), 'caroline');
	await queueReady(await world.openPhone('Yan'), 'bohemian');
	await queueReady(sam, 'prayer');
	const xi = await world.openPhone('Xi');
	await queueReady(xi, 'caroline');
	await queueReady(sam, 'caroline');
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
	return { worker, sam, xi, cmds };
}

const rows = (page: Page) => page.locator(`${LINE} [data-line-row]`);
const ops = (cmds: Cmd[], op: string) => cmds.filter((c) => c.op.op === op);
const rowOf = (page: Page, name: string) => rows(page).filter({ has: page.locator('.n', { hasText: name }) });

async function openLine(page: Page) {
	await page.goto('/');
	await page.locator('[data-region="nowbar"] .handle').click();
	await expect(page.locator(LINE)).toBeVisible();
	// Yan, Sam, Xi, then Sam's second song under Round 2 (#5675).
	await expect(rows(page)).toHaveCount(4);
}

test.describe('previewed', () => {
	test("H-07-AT-06, H-06 §6: Play next on Xi's song moves it up, and the toast says what the TV says", async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await openLine(sam);
		const xiRow = rowOf(sam, 'Xi');
		const title = (await xiRow.locator('b').innerText()).trim();
		await xiRow.locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuPlayNext }).click();
		await expect.poll(() => ops(cmds, 'line.play-next').length).toBe(1);
		// Behind Yan's On deck turn, so the toast says where it really lands.
		await expect(toast(sam).getByText(en.toast.playsAfter(title, 'Yan'))).toBeVisible({ timeout: 10_000 });
		const tv = en.notice.line({ by: 'Sam', what: 'play-next', name: 'Xi' });
		await expect(toast(sam).getByText(en.toast.onTv(tv))).toBeVisible();
		// Yan is On deck and keeps that spot (proposal 14): Xi's song plays right after, 2nd.
		await expect(rows(sam).nth(0)).toContainText('Yan');
		await expect(rows(sam).nth(1)).toContainText('Xi');
		await worker.stop();
	});

	test("H-06-AT-06: taking Xi's song out says so here and on the TV, and Xi's own phone is told", async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam, xi, cmds } = await room(world);
		await xi.goto('/');
		await openLine(sam);
		const xiRow = rowOf(sam, 'Xi');
		const title = (await xiRow.locator('b').innerText()).trim();
		await xiRow.locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuRemoveFromLine }).click();
		await expect.poll(() => ops(cmds, 'line.remove').length).toBe(1);
		await expect(toast(sam).getByText(en.line.removed('Xi', title))).toBeVisible({ timeout: 10_000 });
		const tv = en.notice.line({ by: 'Sam', what: 'remove', name: 'Xi' });
		await expect(toast(sam).getByText(en.toast.onTv(tv))).toBeVisible();
		await expect(rows(sam)).toHaveCount(3);
		// D-38: the owner of the touched turn hears it on their own phone (no Undo: only Sam holds the token).
		await expect(toast(xi).getByText(en.notice.phone.removedYours('Sam', title))).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	test('H-06-AT-09: moving your own song in Everyone has no TV line', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await openLine(sam);
		// Sam's song is 2nd, behind Yan's On deck row; down one, past Xi.
		const own = rows(sam).nth(1);
		await own.locator('button.more').click();
		await expect(sam.getByRole('menuitem', { name: en.line.menuPlayNext })).toBeVisible();
		await sam.keyboard.press('Escape');
		await own.locator('button.grip').focus();
		for (const key of ['Space', 'ArrowDown', 'Space']) await sam.keyboard.press(key);
		await expect.poll(() => ops(cmds, 'line.move').length).toBe(1);
		await expect(toast(sam).getByText(en.toast.lineMoved)).toBeVisible({ timeout: 10_000 });
		await expect(sam.getByText(/^On the TV:/)).toHaveCount(0);
		await worker.stop();
	});

	// The PR's frames: H06_SHOTS=<dir> writes them; any other run skips this.
	test("frames: Xi's ⋯ at 390 and 320, and Play next's toast with the TV line", async ({ world }) => {
		const dir = process.env.H06_SHOTS;
		test.skip(!dir, 'H06_SHOTS not set');
		test.setTimeout(300_000);
		const { worker, sam } = await room(world);
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openLine(sam);
			await rowOf(sam, 'Xi').locator('button.more').click();
			await sam.waitForTimeout(500);
			await sam.screenshot({ path: `${dir}/menu-${width}.png` });
			await sam.keyboard.press('Escape');
		}
		await sam.setViewportSize({ width: 390, height: 844 });
		await rowOf(sam, 'Xi').locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuPlayNext }).click();
		await expect(sam.locator('[data-sonner-toast]').getByText(/^On the TV:/)).toBeVisible({ timeout: 10_000 });
		await sam.waitForTimeout(400);
		await sam.screenshot({ path: `${dir}/play-next-390.png` });
		await worker.stop();
	});
});
