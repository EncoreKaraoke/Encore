// QA-12 (ENC-QA-021), part 3 of 3: the line offline (G-20-AT-11, H-06-AT-12). Cases are in docs/E2E.md#line-editing.
// Sam's touch phone loses its network: nothing of anyone else's can change, and Sam's own swipe waits on the phone,
// then goes out once, with the same opId, when the network is back.
import type { Page } from '@playwright/test';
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

/** Whether the phone has fetched svelte-sonner's own chunk yet (EncToaster's prefetch), read as toast-lazy.spec.ts
 *  does: the chunk is the one naming `data-sonner-theme`. Route it before the page loads. */
async function toasterFetched(page: Page): Promise<() => boolean> {
	let seen = false;
	await page.context().route(
		(u) => u.pathname.startsWith('/_app/immutable/chunks/') && u.pathname.endsWith('.js'),
		async (route) => {
			const res = await route.fetch();
			const body = await res.text();
			if (body.includes('data-sonner-theme')) seen = true;
			return route.fulfill({ response: res, body });
		}
	);
	return () => seen;
}

test('LINE-EDIT-44…49, 58 (G-20-AT-11, H-06-AT-12, H-06-AT-05): offline there is no grip, no swipe or ⋯ on others` rows, and your own swipe waits, then goes once', async ({
	world,
	browser
}) => {
	const { worker, sam } = await lineRoom(world);
	const phone = await touchPhone(world, browser, sam);
	await phone.addInitScript(() => localStorage.setItem('enc-line-peek', '1'));
	const cmds = recordCmds(phone);
	const toaster = await toasterFetched(phone);
	try {
		await openLine(phone);
		// shortcut: offline before that prefetch, a first visit can't draw "Saved on this phone" (sonner's chunk can't
		// load); #3327 draws it without sonner. Once #3327 is on main this wait can go.
		await expect.poll(toaster, { message: 'the toaster chunk was not fetched at idle' }).toBe(true);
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
		const turnId = await rowOf(phone, 'You').getAttribute('data-line-row');
		await swipeRow(phone, 'You', -300);
		await expect(rows(phone).filter({ hasText: mine })).toHaveCount(0);
		await expect(phone.getByText(en.line.offlineMine)).toBeVisible(TOAST);
		await expect(phone.locator('[data-region="toast"] .tv')).toHaveCount(0);
		const saved = await phone.evaluate(
			() => JSON.parse(localStorage.getItem('enc-ops') ?? '[]') as { opId: string; op: unknown }[]
		);
		expect(saved).toHaveLength(1);
		expect(saved[0]!.op).toEqual({ op: 'line.remove', turnId });
		// LINE-EDIT-47: back online, it goes once, with the opId it was saved under.
		await phone.context().setOffline(false);
		await expect.poll(() => ops(cmds, 'line.remove').length, TOAST).toBe(1);
		expect(ops(cmds, 'line.remove')[0]!.opId).toBe(saved[0]!.opId);
		expect(ops(cmds, 'line.remove')[0]!.op).toEqual({ op: 'line.remove', turnId });
		await phone.waitForTimeout(1_500);
		expect(ops(cmds, 'line.remove')).toHaveLength(1);
		await expect(rows(phone).filter({ hasText: mine })).toHaveCount(0);
	} finally {
		await phone.context().close();
		await worker.stop();
	}
});
