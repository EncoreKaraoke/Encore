// QA-12's room for the LINE-EDIT cases (docs/E2E.md#line-editing): a real room, since every edit is the server's to
// apply and Undo. Zed is on stage, paused so the line holds still; Yan is On deck (proposal 14: Yan's to move); Sam,
// Xi and Wu wait in that order, and Sam has a second song for the next round. Sam's phone records each `cmd` it sends.
import type { Browser, Page } from '@playwright/test';
import { expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { stagePaused } from '../probe/audio-probe-support';

export const LINE = '[data-region="line"]';
/** What the line says as a grip moves (#5555): one live region for the whole line, not one per row. */
export const SAID = '[data-region="line-live"]';
export type Cmd = { opId: string; op: { op: string; turnId?: string; toIndex?: number } };

/** Records each `cmd` frame the page's phone socket sends, across reloads. */
export function recordCmds(page: Page): Cmd[] {
	const cmds: Cmd[] = [];
	page.on('websocket', (ws) => {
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
	return cmds;
}

/** `stage: false` puts nobody on stage; with `startParty: false` the room stays idle, and no On deck row is held. */
export async function lineRoom(world: World, stage = true) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian', 'believin']) await readySong(world, sam, q);
	if (stage) await stagePaused(await world.openPhone('Zed'), 'caroline');
	await queueReady(await world.openPhone('Yan'), 'bohemian');
	await queueReady(sam, 'prayer');
	const xi = await world.openPhone('Xi');
	await queueReady(xi, 'caroline');
	const wu = await world.openPhone('Wu');
	await queueReady(wu, 'believin');
	await queueReady(sam, 'caroline');
	const cmds = recordCmds(sam);
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam, xi, wu, cmds };
}

/** This round's rows: Everyone shows every queued round (#5855), and the cases here edit the first one, so a row under
 *  a round marker (Sam's second song) is left out. Now's line heads its first row with "This round" too
 *  (ENC-NGNOW-003), so there the rows stop at the second marker. */
const THIS_ROUND = [
	`${LINE} ol:has(> li[data-rmk]:first-child) > li:not([data-rmk]):not([data-rmk] ~ li[data-rmk] ~ li)`,
	`${LINE} ol:not(:has(> li[data-rmk]:first-child)) > li:not([data-rmk] ~ li)`
]
	.map((s) => `${s} [data-line-row]`)
	.join(', ');
export const rows = (page: Page) => page.locator(THIS_ROUND);
/** The markers between rounds, not Now's "This round" over the first row. */
export const markers = (page: Page) => page.locator(`${LINE} li[data-rmk]:not(:first-child)`);
/** A row by its singer's name; on Now your own row says You in a tag instead (its second line is how far off). */
export const rowOf = (page: Page, name: string) =>
	rows(page).filter({ has: page.locator('.n, .you', { hasText: new RegExp(`^${name}$`) }) });
export const ops = (cmds: Cmd[], op: string) => cmds.filter((c) => c.op.op === op);
export const titleOf = async (page: Page, name: string) => (await rowOf(page, name).locator('b').innerText()).trim();
/** The Everyone rows' singers, top to bottom. */
export const singers = (page: Page) =>
	rows(page).evaluateAll((els) =>
		els.map((e) => (e.querySelector('.who .n') ?? e.querySelector('.you'))?.textContent?.trim() ?? '')
	);

/** `page` takes host (H-06), as the room's host API does it. */
export async function takeHost(page: Page): Promise<void> {
	expect((await page.request.post('/api/room/host')).status()).toBe(200);
}

/** The host's room controls: `locks` by name ('line', 'people'), or `all` for every one. */
export async function setLocks(host: Page, locks: string[], all = false): Promise<void> {
	expect((await host.request.put('/api/room/host/locks', { data: { locks, all } })).ok()).toBe(true);
}

/** From Discover, the pill's handle pushes Now, with The line's Everyone rows under the song (ENC-NGBE-090: no
 *  drawer). Wide, the canvas's Line pane is already open beside Discover (ENC-NGW-005), so nothing is tapped. In an
 *  idle room there is no pill: /line, which is Now on a phone. */
export async function openLine(page: Page, wide = false, idle = false): Promise<void> {
	if (idle) await page.goto('/line');
	else {
		await page.goto('/');
		if (!wide) await page.locator('[data-region="nowbar"] .handle').click();
	}
	if (!wide) await expect(page).toHaveURL(/\/(line|now)$/);
	await expectScreen(page, 'G-20');
	await expect(rows(page)).toHaveCount(4);
	await expect(markers(page)).toHaveCount(1);
}

/** Sam's session on a touch phone (hasTouch, coarse pointer), the same person in the same room. */
export async function touchPhone(world: World, browser: Browser, from: Page, reducedMotion = false): Promise<Page> {
	const ctx = await browser.newContext({
		baseURL: world.baseURL,
		storageState: await from.context().storageState(),
		hasTouch: true,
		isMobile: true,
		viewport: { width: 390, height: 844 },
		reducedMotion: reducedMotion ? 'reduce' : 'no-preference'
	});
	return ctx.newPage();
}

/** A touch swipe on `name`'s row, `dx` px across (left is negative) and `dy` down, in 6 steps, as C6's Swipe reads
 *  pointer events on the row. It starts near the row's right edge, away from the grip's own handlers. */
export async function swipeRow(page: Page, name: string, dx: number, dy = 0): Promise<void> {
	const row = rowOf(page, name);
	const box = (await row.boundingBox())!;
	const x = box.x + box.width * 0.55;
	const y = box.y + box.height / 2;
	const ev = (f: number) => ({
		pointerId: 7,
		pointerType: 'touch',
		isPrimary: true,
		clientX: x + dx * f,
		clientY: y + dy * f
	});
	await row.dispatchEvent('pointerdown', { ...ev(0), button: 0 });
	for (let i = 1; i <= 6; i++) await row.dispatchEvent('pointermove', ev(i / 6));
	await row.dispatchEvent('pointerup', ev(1));
}

/** The row's inline transform, '' at rest. */
export const shift = (page: Page, name: string) =>
	rowOf(page, name).evaluate((el) => (el as HTMLElement).style.transform);

/** A touch drag of `name`'s grip by `places` rows (down is positive), as C6's grip reads pointer events. */
export async function dragGrip(page: Page, name: string, places: number): Promise<void> {
	const row = rowOf(page, name);
	const grip = row.locator('button.grip');
	const box = (await grip.boundingBox())!;
	const step = (await row.boundingBox())!.height + 4;
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	const ev = (dy: number) => ({ pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y + dy });
	await grip.dispatchEvent('pointerdown', { ...ev(0), button: 0 });
	for (let i = 1; i <= 8; i++) await grip.dispatchEvent('pointermove', ev((places * step * i) / 8));
	await grip.dispatchEvent('pointerup', ev(places * step));
}
