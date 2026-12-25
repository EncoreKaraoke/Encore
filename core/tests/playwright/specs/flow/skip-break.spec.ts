// #5676 Skip a break on the phones, on an ENCORE_FIXTURES=1 build. The `T-04/break*` and `T-04/outro` states give
// the song on stage a lyric doc with a 27.5 s solo, a 9.5 s break and a 32 s outro, and put the playhead in them:
// G-24's Singing card (AT-20, AT-21), You're up's lead-in (AT-20 d), and the drawer's Instrumental strip (H-05-AT-18,
// AT-19). The fixture room's songs have no files, so the server refuses a real skip `stale`: the tests read the
// `cmd` frame the tap sends, not the skip's landing.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';
import { recordCmds } from './line-edit-room';

const LYRICS = '[data-region="turn-lyrics"]';
const STRIP = '[data-region="break"]';

/** Sam's phone on `/turn`, holding the `theo` moment with `state` loaded. */
async function samOnTurn(room: FlowRoom, state: string): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	await room.load('theo', state);
	return guest.page;
}

test('G-24-AT-20 (a)-(c): the Singing card shows the break, with Skip only when it is long enough', async ({
	room
}) => {
	const page = await samOnTurn(room, 'singing,T-04/break');
	const card = page.locator(LYRICS);
	await expect(card.getByText('Instrumental', { exact: true })).toBeVisible();
	await expect(card.getByRole('button', { name: 'Skip solo' })).toBeVisible();
	// (e) the icon row keeps its boxes with and without the Skip.
	const icons = page.locator('[data-region="turn-controls"]');
	const withSkip = await icons.boundingBox();
	await room.load('theo', 'singing,T-04/break-short');
	await expect(card.getByText('Instrumental', { exact: true })).toBeVisible();
	await expect(card.getByRole('button', { name: /^Skip / })).toHaveCount(0);
	expect(await icons.boundingBox()).toEqual(withSkip);
	await room.load('theo', 'singing,T-04/outro');
	await expect(card.getByRole('button', { name: 'Skip outro' })).toBeVisible();
	// The last sung line sits above the count, and there is no next line.
	await expect(card.locator('.last')).toBeVisible();
	await expect(card.locator('.next')).toHaveCount(0);
});

test('G-24-AT-20 (f): a song with no break shows no Instrumental line', async ({ room }) => {
	const page = await samOnTurn(room, 'singing');
	await expect(page.locator(LYRICS).locator('.line')).toBeVisible();
	await expect(page.locator(LYRICS).getByText('Instrumental', { exact: true })).toHaveCount(0);
});

test('G-24-AT-20 (d): a 24 s lead-in offers Skip intro in Start’s place; an 8 s one does not', async ({ room }) => {
	const page = await samOnTurn(room, 'youre-up-leadin-long');
	const go = page.locator('[data-region="turn-actions"]');
	await expect(go.getByRole('button', { name: 'Skip intro' })).toBeVisible();
	await expect(go.getByRole('button', { name: 'Start' })).toHaveCount(0);
	await room.load('theo', 'youre-up-leadin');
	await expect(go.locator('[data-region="turn-leadin"]')).toBeVisible();
	await expect(go.getByRole('button', { name: 'Skip intro' })).toHaveCount(0);
});

test('G-24-AT-21: Skip solo sends one play.seek naming its gap', async ({ room }) => {
	const page = await samOnTurn(room, 'singing,T-04/break');
	const cmds = recordCmds(page);
	await page.reload();
	await room.load('theo', 'singing,T-04/break');
	await page.locator(LYRICS).getByRole('button', { name: 'Skip solo' }).click();
	await expect.poll(() => cmds.map((c) => (c as { op?: { op: string } }).op?.op)).toContain('play.seek');
	const seeks = cmds.filter((c) => (c as { op?: { op: string } }).op?.op === 'play.seek');
	expect(seeks).toHaveLength(1);
	expect((seeks[0] as unknown as { op: { fromGap?: number } }).op.fromGap).toEqual(expect.any(Number));
});

/** Sam's phone on `/now` with `state` loaded. The drawer reads the breaks doc on the load: the turn's lyrics URL names
 *  it (#6251). A reload raced the load and could keep the plain doc. */
async function samOnNow(room: FlowRoom, state: string): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/now', host: '/search', tv: '/tv' });
	await room.load('theo', state);
	return guest.page;
}

test('H-05-AT-18: the drawer’s strip shows the break under the playback row, with Skip solo', async ({ room }) => {
	const page = await samOnNow(room, 'T-04/break');
	const strip = page.locator(STRIP);
	await expect(strip.getByText('Instrumental', { exact: true })).toBeVisible();
	await expect(strip.getByRole('button', { name: 'Skip solo' })).toBeVisible();
	// Both boxes in one frame: two boundingBox() calls straddle the sheet's snap and read it at two heights.
	const gap = () =>
		strip.evaluate((el) => {
			const row = document.querySelector('[role="group"][aria-label="Playback"]')!.getBoundingClientRect();
			return el.getBoundingClientRect().top - row.bottom;
		});
	await expect.poll(gap).toBeGreaterThan(-1);
	await room.load('theo', 'T-04/break-short');
	await expect(strip.getByRole('button', { name: /^Skip / })).toHaveCount(0);
});

test('H-05-AT-19, AT-SET-23: under the Skip lock the strip’s Skip is locked and toasts “Alex locked this”', async ({
	room
}) => {
	const page = await samOnNow(room, 'locked-skip,T-04/break');
	const locked = page.locator(STRIP).getByRole('button', { name: 'Skip solo: locked by Alex. Ask Alex' });
	await expect(locked).toBeVisible();
	await locked.click();
	await expect(page.locator('[data-region="toast-shown"]')).toContainText('Alex locked this');
	await expect(page.getByRole('dialog', { name: 'Skip is locked' })).toHaveCount(0);
});

// The PR's frames: SKIP_SHOTS=<dir> writes them; any other run skips this.
test('frames: the break on Singing, You’re up and the drawer at 390 × 844, and at 320 wide', async ({ room }) => {
	const dir = process.env.SKIP_SHOTS;
	test.skip(!dir, 'SKIP_SHOTS not set');
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	const page = guest.page;
	const turnUrl = page.url();
	await page.setViewportSize({ width: 390, height: 844 });
	// Each load reloads too: the drawer reads the turn's doc once, before the first load turns its breaks on.
	const shot = async (state: string, name: string) => {
		await room.load('theo', state);
		await page.reload();
		await room.load('theo', state);
		await page.waitForTimeout(600);
		await page.screenshot({ path: `${dir}/${name}.png` });
	};
	await shot('singing,T-04/break', 'sing-solo');
	await shot('singing,T-04/break-short', 'sing-short');
	await shot('singing,T-04/outro', 'sing-outro');
	await shot('youre-up-leadin-long', 'up-intro');
	await page.goto('/now?at=theo');
	await shot('T-04/break', 'now-solo');
	await shot('T-04/break-short', 'now-short');
	await shot('T-04/outro', 'now-outro');
	await shot('locked-skip,T-04/break', 'now-locked');
	// The narrowest phone: the break row and its Skip still fit on one line.
	await page.setViewportSize({ width: 320, height: 844 });
	await shot('T-04/break', 'now-solo-320');
	await page.goto(turnUrl);
	await shot('singing,T-04/break', 'sing-solo-320');
	await shot('youre-up-leadin-long', 'up-intro-320');
});
