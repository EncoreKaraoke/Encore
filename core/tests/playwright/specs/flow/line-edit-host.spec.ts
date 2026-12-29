// QA-12 (ENC-QA-021), part 3 of 3: the line with a host (H-06) and a locked line. Cases and their acceptance tests are
// in docs/E2E.md#line-editing; each test names its cases. The room is line-edit-room.ts's, and Alex is a real host
// through the room's host API, so every lock is the server's own.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';
import { gateSocket } from '../../world/socket-gate';
import { toastSaying } from '../../world/toast';
import {
	lineRoom,
	openLine,
	ops,
	rowOf,
	rows,
	SAID,
	setLocks,
	shift,
	singers,
	swipeRow,
	takeHost,
	titleOf,
	touchPhone
} from './line-edit-room';

const START = ['Yan', 'You', 'Xi', 'Wu'];
const TOAST = { timeout: 10_000 };
const noPeek = (page: Page) => page.addInitScript(() => localStorage.setItem('enc-line-peek', '1'));
/** AT-SET-23: a locked line's tap, or its refused op, toasts "Alex locked this" (C-24's sheet is gone). */
const lockedToast = (page: Page) => toastSaying(page, en.host.locked.toast('Alex'));

/** Wu's grip by keyboard: Space, `ups` × ↑, Space. */
async function raiseWu(page: Page, ups: number): Promise<void> {
	await rowOf(page, 'Wu').locator('button.grip').focus();
	await page.keyboard.press('Space');
	for (let i = 0; i < ups; i++) await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Space');
}

test.describe('nothing playing', () => {
	test.use({ startParty: false });

	test('LINE-EDIT-59 (H-06-AT-09, host, idle room): with nothing on stage no row is held, so the host moves Wu to 1st', async ({
		world
	}) => {
		const { worker, sam } = await lineRoom(world, false);
		try {
			await takeHost(sam);
			await openLine(sam, false, true);
			expect(await singers(sam)).toEqual(START);
			await raiseWu(sam, 3);
			await expect.poll(() => singers(sam), TOAST).toEqual(['Wu', 'Yan', 'You', 'Xi']);
		} finally {
			await worker.stop();
		}
	});
});

test('LINE-EDIT-60 (H-06-AT-09, host, a song playing): the host gets no bypass; Wu stops 2nd, behind Yan`s On deck row, and says so', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	try {
		await takeHost(sam);
		await openLine(sam);
		const title = await titleOf(sam, 'Wu');
		const live = sam.locator(SAID);
		await rowOf(sam, 'Wu').locator('button.grip').focus();
		for (const key of ['Space', 'ArrowUp', 'ArrowUp', 'ArrowUp']) await sam.keyboard.press(key);
		await expect(live).toHaveText(en.line.sr.at(title, 2, 5) + en.line.sr.held);
		await sam.keyboard.press('Space');
		await expect.poll(() => singers(sam), TOAST).toEqual(['Yan', 'Wu', 'You', 'Xi']);
		// #5311: Wu is as near the front as Yan's On deck row allows, so Wu's Play next is off; You's is on.
		for (const [name, off] of [
			['Wu', true],
			['You', false]
		] as const) {
			await rowOf(sam, name).locator('button.more').click();
			const item = sam.getByRole('menuitem', { name: en.line.menuPlayNext });
			await (off ? expect(item).toBeDisabled() : expect(item).toBeEnabled());
			await sam.keyboard.press('Escape');
		}
	} finally {
		await worker.stop();
	}
});

test('LINE-EDIT-37…41 (G-20-AT-10, H-06-AT-07): Alex`s locked line opens C-24 from its heading; others` rows have no grip or swipe; your own swipes with Undo; Mine keeps its grips', async ({
	world,
	browser
}) => {
	const { worker, sam } = await lineRoom(world);
	const alex = await world.openPhone('Alex');
	const phone = await touchPhone(world, browser, sam);
	await noPeek(phone);
	try {
		await takeHost(alex);
		await setLocks(alex, ['line']);
		await openLine(phone);
		// LINE-EDIT-37: the heading names whose line it is, and a tap toasts who locked it.
		await phone.getByRole('button', { name: en.line.lockedAria('Alex') }).click();
		await expect(lockedToast(phone)).toBeVisible();
		await expect(phone.getByRole('dialog', { name: /line is locked/i })).toHaveCount(0);
		// LINE-EDIT-38
		for (const name of ['Yan', 'Xi', 'Wu']) await expect(rowOf(phone, name).locator('button.grip')).toHaveCount(0);
		// LINE-EDIT-39: a full swipe on Xi's row moves nothing.
		await swipeRow(phone, 'Xi', -300);
		expect(await shift(phone, 'Xi')).toBe('');
		await expect(rows(phone)).toHaveCount(4);
		// LINE-EDIT-40: your own song is yours to take out, lock or not, with Undo.
		const mine = await titleOf(phone, 'You');
		await swipeRow(phone, 'You', -300);
		await expect(toastSaying(phone, en.line.removedYours(mine))).toBeVisible(TOAST);
		await phone.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => singers(phone), TOAST).toEqual(START);
		// LINE-EDIT-41: Mine is your own order, which no lock reaches (03 §1.5).
		await phone.getByRole('button', { name: en.line.mineN(2) }).click();
		await expect(phone.locator('[data-view="mine"] button.grip')).toHaveCount(2);
	} finally {
		await phone.context().close();
		await worker.stop();
	}
});

test('LINE-EDIT-42, 43 (G-20-AT-10): a Remove sent as the line locks is refused `locked`, and the phone opens C-24 and keeps the row', async ({
	world
}) => {
	const { worker, sam, cmds } = await lineRoom(world);
	const alex = await world.openPhone('Alex');
	const gate = await gateSocket(sam);
	try {
		await takeHost(alex);
		await openLine(sam);
		const xi = await rowOf(sam, 'Xi').getAttribute('data-line-row');
		// The lock reaches the server first and Sam's phone only after the tap: the race the reject is for.
		gate.hold();
		await setLocks(alex, ['line']);
		await rowOf(sam, 'Xi').locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuRemoveFromLine }).click();
		await expect.poll(() => ops(cmds, 'line.remove').length).toBe(1);
		const [remove] = ops(cmds, 'line.remove');
		expect(remove!.op).toEqual({ op: 'line.remove', turnId: xi });
		// The server's answer is in, still held: the phone gets the refusal on the socket it sent the Remove on.
		const refused = () =>
			gate.held.some((m) => {
				const f = JSON.parse(m) as { t?: string; opId?: string; code?: string };
				return f.t === 'reject' && f.opId === remove!.opId && f.code === 'locked';
			});
		await expect.poll(refused, TOAST).toBe(true);
		gate.open();
		// LINE-EDIT-42
		await expect(lockedToast(sam)).toBeVisible(TOAST);
		// LINE-EDIT-43
		await expect.poll(() => singers(sam), TOAST).toEqual(START);
	} finally {
		await worker.stop();
	}
});

test('#5310 (H-06 §7, §11): a lock landing mid-drag puts the row back and sends nothing, by pointer and by keyboard', async ({
	world
}) => {
	const { worker, sam, cmds } = await lineRoom(world);
	const alex = await world.openPhone('Alex');
	try {
		await takeHost(alex);
		await openLine(sam);
		const wu = rowOf(sam, 'Wu');
		const title = await titleOf(sam, 'Wu');
		// By pointer: Wu's row follows the finger up, and the lock lands before it is let go. Now's line sits under the
		// song card, so the row is brought into view for the mouse to reach it.
		await wu.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		const grip = await wu.locator('button.grip').boundingBox();
		await sam.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
		await sam.mouse.down();
		await sam.mouse.move(grip!.x + grip!.width / 2, grip!.y - 60, { steps: 4 });
		await expect(wu).toHaveClass(/\bdrag\b/);
		await setLocks(alex, ['line']);
		await expect(wu.locator('button.grip')).toHaveCount(0, TOAST);
		await expect(wu).not.toHaveClass(/\bdrag\b/);
		expect(await wu.evaluate((el) => (el as HTMLElement).style.transform)).toBe('');
		await expect(sam.locator(SAID)).toHaveText(en.line.sr.putBack(title, 4));
		await sam.mouse.up();
		// By keyboard: picked up and moved, then the lock lands; the row is not dropped where it was.
		await setLocks(alex, []);
		await rowOf(sam, 'Wu').locator('button.grip').focus();
		for (const key of ['Space', 'ArrowUp']) await sam.keyboard.press(key);
		await setLocks(alex, ['line']);
		await expect(wu.locator('button.grip')).toHaveCount(0, TOAST);
		await expect(wu).not.toHaveClass(/\bdrag\b/);
		await expect(lockedToast(sam)).toHaveCount(0);
		expect(ops(cmds, 'line.move')).toEqual([]);
		expect(await singers(sam)).toEqual(START);
	} finally {
		await worker.stop();
	}
});

test.describe('host away', () => {
	test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_AWAY_AFTER_MS: '1500' } });

	test('LINE-EDIT-50, 51 (H-06-AT-08): Alex`s phone goes quiet past the grace; Xi`s grip comes back without a reload, and the TV says the line is open', async ({
		world
	}) => {
		// The shortest grace is 1 minute, and the away sweep runs every 20 s.
		test.setTimeout(240_000);
		const { worker, sam } = await lineRoom(world);
		const alex = await world.openPhone('Alex');
		const tv = await world.openTv();
		const notices: string[] = [];
		let listening = false;
		tv.on('websocket', (ws) =>
			ws.on('framereceived', ({ payload }) => {
				if (listening && typeof payload === 'string' && payload.includes('"notice.open"')) notices.push(payload);
			})
		);
		try {
			await tv.reload();
			await takeHost(alex);
			expect(
				(await alex.request.put('/api/room/settings', { data: { patch: { presenceGraceMinutes: 1 } } })).ok()
			).toBe(true);
			await setLocks(alex, ['line']);
			await openLine(sam);
			await expect(rowOf(sam, 'Xi').locator('button.grip')).toHaveCount(0);
			await alex.context().close();
			const closedAt = Date.now();
			listening = true;
			// LINE-EDIT-50: not before the 1-minute grace (less a few seconds of clock slack), and without a reload.
			await expect(rowOf(sam, 'Xi').locator('button.grip')).toHaveCount(1, { timeout: 150_000 });
			expect(Date.now() - closedAt).toBeGreaterThanOrEqual(55_000);
			// LINE-EDIT-51
			await expect.poll(() => notices.length, TOAST).toBeGreaterThan(0);
		} finally {
			await worker.stop();
		}
	});
});

test('LINE-EDIT-52…57 (H-06-AT-05): one room through each host state; Xi`s row has a grip only while the line is open to Sam', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	const alex = await world.openPhone('Alex');
	const xiGrip = () => rowOf(sam, 'Xi').locator('button.grip');
	const chip = () => sam.getByRole('button', { name: en.line.lockedAria('Alex') });
	const personItem = async () => {
		await rowOf(sam, 'Xi').locator('button.more').click();
		const item = sam.getByRole('menuitem', { name: en.line.menuRemovePerson('Xi') });
		const shown = await item.isVisible();
		await sam.keyboard.press('Escape');
		return shown;
	};
	try {
		await openLine(sam);
		// LINE-EDIT-52: no host, so the room is everyone's.
		await expect(xiGrip()).toHaveCount(1);
		await expect(chip()).toHaveCount(0);
		// LINE-EDIT-54: Alex is host and locks nothing.
		await takeHost(alex);
		await sam.waitForTimeout(500);
		await expect(xiGrip()).toHaveCount(1);
		// LINE-EDIT-55: Alex locks the line.
		await setLocks(alex, ['line']);
		await expect(xiGrip()).toHaveCount(0, TOAST);
		await expect(chip()).toBeVisible();
		// LINE-EDIT-56: Alex locks everything.
		await setLocks(alex, [], true);
		await expect(xiGrip()).toHaveCount(0);
		await expect(chip()).toBeVisible();
		// LINE-EDIT-57: people locked only: the line is open again, and Remove Xi from the room is not Sam's.
		await setLocks(alex, ['people']);
		await expect(xiGrip()).toHaveCount(1, TOAST);
		await expect(chip()).toHaveCount(0);
		expect(await personItem()).toBe(false);
		// LINE-EDIT-53: Alex lets go and Sam takes host: every control is Sam's.
		expect((await alex.request.delete('/api/room/host')).ok()).toBe(true);
		await takeHost(sam);
		await expect.poll(personItem, TOAST).toBe(true);
		await expect(xiGrip()).toHaveCount(1);
	} finally {
		await worker.stop();
	}
});
