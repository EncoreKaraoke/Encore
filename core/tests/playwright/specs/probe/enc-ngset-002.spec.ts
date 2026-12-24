// ENC-NGSET-002 in the /components/enc gallery: a destructive row confirms in place, the safe answer focused and no
// dialog (AT-SET-06); Esc or the safe answer puts the row back with focus on it, and opening a second confirm closes
// the first (AT-SET-07). Also the stepper past its ceiling (No limit), the in-row edit, and the waits' count and Undo.
// axe (QA-09) runs over the section in the `component` project.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { t } from '$lib/copy';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

// The gallery's words: the in-row ones, and those it reuses from other keys.
const w = {
	...t.confirm.inRow,
	end: {
		row: t.host.control.night.label,
		ask: t.confirm.endNight.title,
		keep: t.turn.singing.keepGoing,
		act: t.confirm.inRow.endAct
	},
	songsInQueue: t.room.turns.limit.label,
	perPerson: t.room.turns.limit.hint,
	noLimit: t.room.turns.limit.none,
	songsInQueue: t.room.turns.limit.label,
	perPerson: t.room.turns.limit.hint,
	name: t.playlist.name.label,
	addScreen: t.room.addScreen.title,
	undo: t.toast.undo
};
const leave = w.leave("Maya's room");
const KIT_MORE = t.settings.more(w.songsInQueue);
const KIT_LESS = t.settings.less(w.songsInQueue);

async function open(page: Page) {
	await page.setViewportSize({ width: 390, height: 844 });
	const q = frameQuery({ frame: 'phone', phase: 'peak', reduceMotion: true, section: 'NGSET-002' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('section#NGSET-002').waitFor();
}
const confirm = (page: Page) => page.locator('[data-state="confirm"]');
const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');

test('AT-SET-06: a destructive row opens its confirm in place, the safe answer focused, no dialog', async ({
	page
}) => {
	await open(page);
	const row = page.getByRole('button', { name: w.end.row, exact: true });
	const before = (await row.boundingBox())!;
	await row.click();
	const ask = confirm(page).getByRole('group', { name: w.end.ask });
	await expect(ask).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(ask.getByRole('button', { name: w.end.keep })).toBeFocused();
	// The safe answer comes first; the act is the danger one with its verb.
	const answers = ask.getByRole('button');
	await expect(answers).toHaveText([w.end.keep, w.end.act]);
	// In place: the question starts where the row was.
	const at = (await ask.boundingBox())!;
	expect(Math.abs(at.y - before.y)).toBeLessThanOrEqual(1);
	await ask.getByRole('button', { name: w.end.act }).click();
	await expect(confirm(page)).toHaveAttribute('data-done', 'end');
	await expect(page.getByRole('button', { name: w.end.row, exact: true })).toBeVisible();
});

test('AT-SET-07: Esc or the safe answer restores the row and focuses it; one confirm open at a time', async ({
	page
}) => {
	await open(page);
	const end = page.getByRole('button', { name: w.end.row, exact: true });
	await end.click();
	await page.keyboard.press('Escape');
	await expect(end).toBeFocused();
	await expect(confirm(page).getByRole('group')).toHaveCount(0);

	await end.click();
	await confirm(page).getByRole('button', { name: w.end.keep }).click();
	await expect(end).toBeFocused();
	await expect(confirm(page)).not.toHaveAttribute('data-done');

	await end.click();
	await page.getByRole('button', { name: leave.row, exact: true }).click();
	await expect(confirm(page).getByRole('group')).toHaveCount(1);
	await expect(confirm(page).getByRole('group', { name: leave.ask })).toBeVisible();
	await expect(end).toBeVisible();
	await expect(confirm(page).getByRole('button', { name: leave.keep })).toBeFocused();
});

test('the stepper steps past 20 to No limit, and back down to 20', async ({ page }) => {
	await open(page);
	const rows = page.locator('[data-state="rows"]');
	const out = rows.locator('output');
	const plus = rows.getByRole('button', { name: KIT_MORE });
	await expect(out).toHaveText('19');
	await plus.click();
	await expect(out).toHaveText('20');
	await plus.click();
	await expect(out).toHaveText(w.noLimit);
	await expect(plus).toBeDisabled();
	await rows.getByRole('button', { name: KIT_LESS }).click();
	await expect(out).toHaveText('20');
	await expect(rows.getByText(w.perPerson)).toBeVisible();
	await expect(rows.locator('[data-fix]')).toHaveCount(1);
});

test('the name edits in its row; Esc puts it back unchanged and Enter saves', async ({ page }) => {
	await open(page);
	const rows = page.locator('[data-state="rows"]');
	const pill = rows.getByRole('button', { name: `${w.name} Maya's room` });
	await pill.click();
	const field = rows.getByRole('textbox', { name: w.name });
	await expect(field).toBeFocused();
	await field.fill('Tuesday');
	await page.keyboard.press('Escape');
	await expect(pill).toBeFocused();
	await pill.click();
	await rows.getByRole('textbox', { name: w.name }).fill('Tuesday');
	await page.keyboard.press('Enter');
	const saved = rows.getByRole('button', { name: `${w.name} Tuesday` });
	await expect(saved).toBeFocused();
	expect(await focusedText(page)).toBe('Tuesday');
	await rows.getByRole('button', { name: w.addScreen }).click();
	await expect(rows.getByRole('textbox', { name: w.code })).toBeFocused();
});

test('a wait counts down in m:ss and its action takes it away', async ({ page }) => {
	await open(page);
	const pending = page.locator('[data-state="pending"]');
	await expect(pending.getByText(new RegExp(`^${w.takeIn('')}[12]:\\d\\d$`))).toBeVisible();
	await pending.getByRole('button', { name: w.undo }).click();
	await expect(pending.getByText(w.askedHost('Sam'))).toHaveCount(0);
	await expect(pending.getByText(w.asked('Maya'))).toBeVisible();
});
