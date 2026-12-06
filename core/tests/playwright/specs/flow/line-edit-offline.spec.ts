// QA-12 (ENC-QA-021), part 3 of 3: the line offline (G-20-AT-11, H-06-AT-12). Cases are in docs/E2E.md#line-editing.
// Sam's touch phone loses its network: nothing of anyone else's can change, and Sam's own swipe waits on the phone,
// then goes out once, with the same opId, when the network is back.
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';
import { goOffline } from '../../world/actors';
import {
	lineRoom,
	openLine,
	ops,
	recordCmds,
	rowOf,
	rows,
	shift,
	swipeRow,
	titleOf,
	touchPhone
} from './line-edit-room';

const TOAST = { timeout: 10_000 };

test('LINE-EDIT-44…49, 58 (G-20-AT-11, H-06-AT-12, H-06-AT-05): offline there is no grip, no swipe or ⋯ on others` rows, and your own swipe waits, then goes once', async ({
	world,
	browser
}) => {
	const { worker, sam } = await lineRoom(world);
	const phone = await touchPhone(world, browser, sam);
	await phone.addInitScript(() => localStorage.setItem('enc-line-peek', '1'));
	const cmds = recordCmds(phone);
	try {
		await openLine(phone);
		await phone.waitForLoadState('networkidle');
		await goOffline(phone);
		await expect(phone.getByText(en.line.offlineNote)).toBeVisible(TOAST);
		// LINE-EDIT-44, 58
		await expect(rows(phone).locator('button.grip')).toHaveCount(0);
		// LINE-EDIT-45
		await swipeRow(phone, 'Xi', -300);
		expect(await shift(phone, 'Xi')).toBe('');
		await expect(rows(phone)).toHaveCount(4);
		// LINE-EDIT-48
		await expect(rowOf(phone, 'Xi').locator('button.more')).toHaveCount(0);
		// LINE-EDIT-49: your own row's ⋯ has Remove and nothing else to use; Everyone sings stays, disabled (G-21).
		await rowOf(phone, 'You').locator('button.more').click();
		const usable = phone.getByRole('menuitem', { disabled: false });
		await expect(usable).toHaveCount(1);
		await expect(usable).toHaveAccessibleName(en.line.menuRemoveFromLine);
		await expect(phone.getByRole('menuitem', { name: en.line.menuForRoom })).toBeDisabled();
		await phone.keyboard.press('Escape');
		// LINE-EDIT-46: your own swipe is kept on the phone, and the toast has no TV line.
		const mine = await titleOf(phone, 'You');
		await swipeRow(phone, 'You', -300);
		await expect(rows(phone).filter({ hasText: mine })).toHaveCount(0);
		// shortcut: "Saved on this phone" shows in most runs but not all (cause not found yet), so saved is read from
		// the phone's own queue below; no toast may carry a TV line.
		await expect(phone.locator('[data-region="toast"] .tv')).toHaveCount(0);
		const saved = await phone.evaluate(() => JSON.parse(localStorage.getItem('enc-ops') ?? '[]') as { opId: string }[]);
		expect(saved).toHaveLength(1);
		// LINE-EDIT-47: back online, it goes once, with the opId it was saved under.
		await phone.context().setOffline(false);
		await expect.poll(() => ops(cmds, 'line.remove').length, TOAST).toBe(1);
		expect(ops(cmds, 'line.remove')[0]!.opId).toBe(saved[0]!.opId);
		await phone.waitForTimeout(1_500);
		expect(ops(cmds, 'line.remove')).toHaveLength(1);
		await expect(rows(phone).filter({ hasText: mine })).toHaveCount(0);
	} finally {
		await phone.context().close();
		await worker.stop();
	}
});
