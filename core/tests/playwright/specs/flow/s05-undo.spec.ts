// S-05 Toast with Undo, its behaviour (#4877): an undoable action shows the toast with Undo, Undo inside the window
// sends the inverse op and puts the row back, and a toast left alone goes after its time with nothing sent. The room is
// line-edit-room.ts's: Zed on stage, Yan On deck, then Sam ("You" on Sam's phone), Xi and Wu.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import { en } from '$lib/copy/en';
import { durations } from '$lib/design/tokens';
import { toast } from '../../world/toast';
import { lineRoom, openLine, ops, rowOf, rows, singers, titleOf } from './line-edit-room';

const START = ['Yan', 'You', 'Xi', 'Wu'];
const TOAST = { timeout: 10_000 };
const depth = (page: Page) => page.evaluate(() => history.length);

async function removeXi(sam: Page): Promise<string> {
	const title = await titleOf(sam, 'Xi');
	await rowOf(sam, 'Xi').locator('button.more').click();
	await sam.getByRole('menuitem', { name: en.line.menuRemoveFromLine }).click();
	await expect(toast(sam).getByText(en.line.removed('Xi', title))).toBeVisible(TOAST);
	await expectScreen(sam, 'S-05');
	await expect(toast(sam).getByRole('button', { name: en.toast.undo })).toBeVisible();
	return title;
}

test('S-05-AT-03, AT-05: Undo inside the window sends one inverse op and puts Xi back in place, with no history entry', async ({
	world
}) => {
	const { worker, sam, xi, cmds } = await lineRoom(world);
	try {
		await openLine(xi);
		await openLine(sam);
		const before = await depth(sam);
		await removeXi(sam);
		await expect(rows(sam)).toHaveCount(3);
		await toast(sam).getByRole('button', { name: en.toast.undo }).click();
		await expect.poll(() => singers(sam), TOAST).toEqual(START);
		await expect.poll(() => singers(xi), TOAST).toEqual(['Yan', 'Sam', 'You', 'Wu']);
		expect(ops(cmds, 'line.undo')).toHaveLength(1);
		await expect(toast(sam).getByRole('button', { name: en.toast.undo })).toHaveCount(0);
		expect(await depth(sam)).toBe(before);
	} finally {
		await worker.stop();
	}
});

test('S-05-AT-03: a toast left alone goes after its time; Xi stays out on both phones and no Undo is sent', async ({
	world
}) => {
	const { worker, sam, xi, cmds } = await lineRoom(world);
	try {
		await openLine(xi);
		await openLine(sam);
		const before = await depth(sam);
		await removeXi(sam);
		await expect(toast(sam).getByRole('button', { name: en.toast.undo })).toHaveCount(0, {
			timeout: durations.toast + 5_000
		});
		await expect(rows(sam)).toHaveCount(3);
		await expect(rows(xi)).toHaveCount(3);
		expect(await singers(sam)).not.toContain('Xi');
		expect(ops(cmds, 'line.undo')).toHaveLength(0);
		expect(await depth(sam)).toBe(before);
	} finally {
		await worker.stop();
	}
});

test('#4987 S-05 §5: focus on Undo holds the toast past its time; focus leaving gives it its time again', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	try {
		await openLine(sam);
		await removeXi(sam);
		const undo = toast(sam).getByRole('button', { name: en.toast.undo });
		await undo.focus();
		await sam.waitForTimeout(durations.toast + 1_500);
		await expect(undo).toBeVisible();
		await expect(undo).toBeFocused();
		await undo.blur();
		await expect(undo).toHaveCount(0, { timeout: durations.toast + 5_000 });
	} finally {
		await worker.stop();
	}
});

test('#5503: with the drawer open, Tab from its last stop and Alt+T reach Undo; Tab or Escape out of it goes back into the drawer', async ({
	world
}) => {
	const { worker, sam } = await lineRoom(world);
	try {
		await openLine(sam);
		await removeXi(sam);
		const undo = toast(sam).getByRole('button', { name: en.toast.undo });
		const drawer = sam.locator('[aria-modal="true"][data-state="open"]').last();
		const inDrawer = () => drawer.evaluate((d) => d.contains(document.activeElement));
		await drawer.evaluate((d) => {
			const stops = [...d.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), [tabindex="0"]')];
			const shown = stops.filter((s) => s.getClientRects().length);
			shown.at(-1)?.focus();
		});
		expect(await inDrawer()).toBe(true);
		await sam.keyboard.press('Tab');
		await expect(undo).toBeFocused();
		await sam.keyboard.press('Tab');
		await expect.poll(inDrawer).toBe(true);
		// Sonner's own shortcut puts focus on the toast list; the next Tab is Undo.
		await sam.keyboard.press('Alt+KeyT');
		await sam.keyboard.press('Tab');
		await expect(undo).toBeFocused();
		await sam.keyboard.press('Escape');
		await expect(drawer).toBeVisible();
		await expect.poll(inDrawer).toBe(true);
	} finally {
		await worker.stop();
	}
});
