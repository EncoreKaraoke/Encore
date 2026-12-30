// QA-12 (ENC-QA-021), part 1 of 3: LINE-EDIT-01…21, reordering and Undo on G-20 / H-06, on touch and keyboard. The
// cases and the acceptance tests they come from are listed in docs/E2E.md#line-editing; each test names its cases.
// The room is line-edit-room.ts's: Zed on stage, Yan On deck, then Sam ("You" on Sam's phone), Xi and Wu.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import { en } from '$lib/copy/en';
import { toast } from '../../world/toast';
import { sendPlayerCommand } from '../probe/audio-probe-support';
import {
	dragGrip,
	LINE,
	lineRoom,
	openLine,
	ops,
	rowOf,
	rows,
	SAID,
	singers,
	titleOf,
	touchPhone
} from './line-edit-room';

const START = ['Yan', 'You', 'Xi', 'Wu'];
const TOAST = { timeout: 10_000 };
const tvLine = (what: 'move' | 'remove' | 'play-next', name: string) =>
	en.toast.onTv(en.notice.line({ by: 'Sam', what, name }));

test('LINE-EDIT-01, 02, 03 (G-20-AT-06): a touch drag of Xi`s grip moves the row, the toast names the TV line, Undo puts it back', async ({
	world,
	browser
}) => {
	const { worker, sam } = await lineRoom(world);
	const phone = await touchPhone(world, browser, sam);
	try {
		await openLine(phone);
		expect(await singers(phone)).toEqual(START);
		// LINE-EDIT-01: one place down, below Wu.
		await dragGrip(phone, 'Xi', 1);
		await expect.poll(() => singers(phone), TOAST).toEqual(['Yan', 'You', 'Wu', 'Xi']);
		// LINE-EDIT-02: someone else's song, so the toast says what the TV says.
		await expect(toast(phone).getByText(en.toast.lineMoved)).toBeVisible(TOAST);
		await expect(toast(phone).getByText(tvLine('move', 'Xi'))).toBeVisible();
		// LINE-EDIT-03
		await phone.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => singers(phone), TOAST).toEqual(START);
	} finally {
		await phone.context().close();
		await worker.stop();
	}
});

test('LINE-EDIT-04…09 (G-20-AT-07): Xi`s grip by keyboard says each step, drops with one line.move and a toast, keeps focus; Escape puts back', async ({
	world
}) => {
	const { worker, sam, cmds } = await lineRoom(world);
	try {
		await openLine(sam);
		const title = await titleOf(sam, 'Xi');
		const grip = rowOf(sam, 'Xi').locator('button.grip');
		const live = sam.locator(SAID);
		await grip.focus();
		// LINE-EDIT-04: an arrow before Space moves nothing.
		await sam.keyboard.press('ArrowDown');
		await expect(live).toHaveText(en.line.sr.pressSpace(title));
		expect(await singers(sam)).toEqual(START);
		// LINE-EDIT-05
		await sam.keyboard.press('Space');
		await expect(live).toHaveText(en.line.sr.pickedUp(title, 3, 5));
		// LINE-EDIT-06
		await sam.keyboard.press('ArrowDown');
		await expect(live).toContainText(en.line.sr.at(title, 4, 5));
		// LINE-EDIT-07: the drop sends one line.move and toasts with Undo.
		await sam.keyboard.press('Space');
		await expect.poll(() => ops(cmds, 'line.move').length).toBe(1);
		expect(ops(cmds, 'line.move')[0]!.op).toMatchObject({ toIndex: 3 });
		await expect(toast(sam).getByText(en.toast.lineMoved)).toBeVisible(TOAST);
		await expect(sam.getByRole('button', { name: 'Undo' })).toBeVisible();
		await expect.poll(() => singers(sam), TOAST).toEqual(['Yan', 'You', 'Wu', 'Xi']);
		// LINE-EDIT-08: focus stays on the grip, where the row now is.
		await expect(rowOf(sam, 'Xi').locator('button.grip')).toBeFocused();
		// LINE-EDIT-09: picked up again and moved, Escape puts it back: no op, and the order stands.
		await sam.keyboard.press('Space');
		await sam.keyboard.press('ArrowUp');
		await sam.keyboard.press('Escape');
		await expect(sam.locator(SAID)).toHaveText(en.line.sr.putBack(title, 4));
		await expect(sam.locator(LINE)).toBeVisible();
		expect(ops(cmds, 'line.move')).toHaveLength(1);
		expect(await singers(sam)).toEqual(['Yan', 'You', 'Wu', 'Xi']);
	} finally {
		await worker.stop();
	}
});

test('LINE-EDIT-10, 11 (H-06-AT-10): Wu`s row by keyboard from 4th to 2nd says so on the TV line, and Undo restores it', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	try {
		await openLine(sam);
		const title = await titleOf(sam, 'Wu');
		await rowOf(sam, 'Wu').locator('button.grip').focus();
		// Up two, past Xi and Sam: 2nd, right behind Yan's On deck row, which keeps its spot (proposal 14).
		for (const key of ['Space', 'ArrowUp', 'ArrowUp']) await sam.keyboard.press(key);
		await expect(sam.locator(SAID)).toContainText(en.line.sr.at(title, 2, 5));
		await sam.keyboard.press('Space');
		// The drop's words give way to the move's answer in the line's one region (#5555): Yan is still up next.
		await expect(sam.locator(SAID)).toHaveText(en.line.sr.saved, TOAST);
		await expect.poll(() => singers(sam), TOAST).toEqual(['Yan', 'Wu', 'You', 'Xi']);
		// LINE-EDIT-10
		await expect(toast(sam).getByText(tvLine('move', 'Wu'))).toBeVisible(TOAST);
		// LINE-EDIT-11
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => singers(sam), TOAST).toEqual(START);
	} finally {
		await worker.stop();
	}
});

test('LINE-EDIT-12, 13 (H-06-AT-09): moving your own song has no TV line in the toast, and the TV is sent no notice', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	const tv = await world.openTv();
	const notices: string[] = [];
	tv.on('websocket', (ws) =>
		ws.on('framereceived', ({ payload }) => {
			if (typeof payload === 'string' && payload.includes('"notice.line"')) notices.push(payload);
		})
	);
	try {
		await tv.reload();
		await openLine(sam);
		await rowOf(sam, 'You').locator('button.grip').focus();
		// Down one: Yan's On deck row keeps 1st (proposal 14), so the case reads "moved up or down" (docs/E2E.md).
		for (const key of ['Space', 'ArrowDown', 'Space']) await sam.keyboard.press(key);
		await expect.poll(() => singers(sam), TOAST).toEqual(['Yan', 'Xi', 'You', 'Wu']);
		await expect(toast(sam).getByText(en.toast.lineMoved)).toBeVisible(TOAST);
		// LINE-EDIT-12
		await expect(sam.getByText(/^On the TV:/)).toHaveCount(0);
		// LINE-EDIT-13: a beat for the broadcast; nothing for the TV to say.
		await sam.waitForTimeout(1_500);
		expect(notices).toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('LINE-EDIT-14, 15, 20, 21 (QA-12, H-06-AT-06): ⋯ › Remove takes Xi`s song out with the TV line, Xi is told; Undo brings it back on both phones', async ({
	world
}) => {
	const { worker, sam, xi } = await lineRoom(world);
	try {
		await openLine(xi);
		await openLine(sam);
		const title = await titleOf(sam, 'Xi');
		await rowOf(sam, 'Xi').locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuRemoveFromLine }).click();
		// LINE-EDIT-14
		await expect(toast(sam).getByText(en.line.removed('Xi', title))).toBeVisible(TOAST);
		await expect(toast(sam).getByText(tvLine('remove', 'Xi'))).toBeVisible();
		await expect(rows(sam)).toHaveCount(3);
		// LINE-EDIT-20: Xi's own phone is told, and the row is gone there too.
		await expect(toast(xi).getByText(en.notice.phone.removedYours('Sam', title))).toBeVisible(TOAST);
		await expect(rows(xi)).toHaveCount(3);
		// LINE-EDIT-15
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => singers(sam), TOAST).toEqual(START);
		// LINE-EDIT-21
		await expect.poll(() => singers(xi), TOAST).toEqual(['Yan', 'Sam', 'You', 'Wu']);
	} finally {
		await worker.stop();
	}
});

test('LINE-EDIT-16, 17 (QA-12, H-07): ⋯ › Play next puts Wu`s song right after the On deck row, and Undo puts it back 4th', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	try {
		await openLine(sam);
		const title = await titleOf(sam, 'Wu');
		await rowOf(sam, 'Wu').locator('button.more').click();
		await expectScreen(sam, 'H-07');
		await sam.getByRole('menuitem', { name: en.line.menuPlayNext }).click();
		// LINE-EDIT-16: Yan keeps On deck (proposal 14), so the toast says where it really lands.
		await expect(toast(sam).getByText(en.toast.playsAfter(title, 'Yan'))).toBeVisible(TOAST);
		await expect(toast(sam).getByText(tvLine('play-next', 'Wu'))).toBeVisible();
		await expect.poll(() => singers(sam), TOAST).toEqual(['Yan', 'Wu', 'You', 'Xi']);
		// LINE-EDIT-17
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => singers(sam), TOAST).toEqual(START);
	} finally {
		await worker.stop();
	}
});

test('LINE-EDIT-18, 19 (G-20-AT-09): Undo after the song on stage changed says it is too late, with no button', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	try {
		await openLine(sam);
		await rowOf(sam, 'Xi').locator('button.grip').focus();
		for (const key of ['Space', 'ArrowDown', 'Space']) await sam.keyboard.press(key);
		const undo = sam.getByRole('button', { name: 'Undo' });
		await expect(undo).toBeVisible(TOAST);
		// The song on stage moves on before the tap: Zed's ends, Yan's starts.
		await sendPlayerCommand(sam, { cmd: 'skip' });
		// Yan's song is on stage now, Now's line's "Now singing", not a row (ENC-NGNOW-003).
		await expect(rowOf(sam, 'Yan')).toHaveCount(0, TOAST);
		// The toast turns too late the moment the stage moves, with no tap to wait for (G-20 §7, #4964).
		// LINE-EDIT-18
		const late = toast(sam).getByText(en.toast.tooLate(en.toast.why.songChanged));
		await expect(late).toBeVisible(TOAST);
		// LINE-EDIT-19
		await expect(sam.getByRole('button', { name: 'Undo' })).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

test('G-20-AT-07, proposal 14: a grip stops one row below Yan`s On deck row, by keyboard and by touch, and lands there', async ({
	world,
	browser
}) => {
	const { worker, sam, cmds } = await lineRoom(world);
	const phone = await touchPhone(world, browser, sam);
	try {
		await openLine(sam);
		const title = await titleOf(sam, 'You');
		const live = sam.locator(SAID);
		await rowOf(sam, 'You').locator('button.grip').focus();
		// Already right behind Yan: up says why it stays, and the drop moves nothing.
		for (const key of ['Space', 'ArrowUp']) await sam.keyboard.press(key);
		await expect(live).toHaveText(en.line.sr.at(title, 2, 5) + en.line.sr.held);
		await sam.keyboard.press('Space');
		await expect(live).toHaveText(en.line.sr.droppedSame(title, 2));
		expect(ops(cmds, 'line.move')).toHaveLength(0);
		// A touch drag of Wu's row far past the top lands 2nd, behind Yan, not 1st.
		await openLine(phone);
		await dragGrip(phone, 'Wu', -4);
		await expect.poll(() => singers(phone), TOAST).toEqual(['Yan', 'Wu', 'You', 'Xi']);
	} finally {
		await phone.context().close();
		await worker.stop();
	}
});

/** Yan's song out of the line, so Sam's own row is On deck: Everyone reads You, Xi, Wu. */
async function samOnDeck(sam: Page): Promise<void> {
	await openLine(sam);
	await rowOf(sam, 'Yan').locator('button.more').click();
	await sam.getByRole('menuitem', { name: en.line.menuRemoveFromLine }).click();
	await expect.poll(() => singers(sam), TOAST).toEqual(['You', 'Xi', 'Wu']);
}

test('G-20-AT-07, proposal 14: your own On deck row is not held from you; its grip moves it down', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	try {
		await samOnDeck(sam);
		await rowOf(sam, 'You').locator('button.grip').focus();
		for (const key of ['Space', 'ArrowDown', 'Space']) await sam.keyboard.press(key);
		await expect.poll(() => singers(sam), TOAST).toEqual(['Xi', 'You', 'Wu']);
	} finally {
		await worker.stop();
	}
});

test('G-20-AT-07, proposal 14: your own On deck row holds nothing against you; Wu`s row goes to 1st in front of it', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	try {
		await samOnDeck(sam);
		await rowOf(sam, 'Wu').locator('button.grip').focus();
		for (const key of ['Space', 'ArrowUp', 'ArrowUp', 'Space']) await sam.keyboard.press(key);
		await expect.poll(() => singers(sam), TOAST).toEqual(['Wu', 'You', 'Xi']);
	} finally {
		await worker.stop();
	}
});
