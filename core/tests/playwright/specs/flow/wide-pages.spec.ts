// ENC-NGW-008 (wide.md §4 "Popovers and sheets become pages") on an ENCORE_FIXTURES=1 build: on the canvas Your song
// offers Leave the line and asks Remove and Leave in place (AT-W-24), and Report is a centre page of its own, from the
// song's ⋯ (spot-song-report) or from Now (spot-now-report), and so are Save and Sing it with someone (spot-save,
// spot-duet-who), from any menu or a cold URL. `theo`: Theo's Mr Brightside on stage, Sam's Valerie 3rd.
// The room's acks (the confirm's op) are probe/your-song.spec.ts's.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const PAGE = '[data-region="push-page"]';
const REPORT = '[data-region="report-page"]';
const LEAVE = new RegExp(`^${en.turn.leave}`);
const SIZES = [
	[1180, 820],
	[820, 1180]
] as const;

async function wide(page: Page, w: number, h: number, path: string) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: w, height: h });
	await page.goto(path);
	await expect(page.locator('[data-region="line-pane"]')).toBeVisible({ timeout: 15_000 });
}

async function yourSong(page: Page, w: number, h: number) {
	await wide(page, w, h, '/?at=theo');
	await page
		.getByRole('link', { name: en.turn.yours.open('Valerie') })
		.filter({ visible: true })
		.first()
		.click();
	await expect(page).toHaveURL(/\/you\/song\/turn-sam-valerie$/);
	await expect(page.locator('[data-centre-page]')).toBeVisible();
}

for (const [w, h] of SIZES)
	test(`AT-W-24: Your song at ${w}×${h} has Leave the line, and Remove and Leave ask in place`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await yourSong(page, w, h);
		const p = page.locator(PAGE);
		const actions = p.locator('[data-region="your-song-actions"] > button');
		await expect(actions).toHaveText([
			en.duet.who.label,
			en.turn.yours.later + en.turn.yours.laterSub,
			en.turn.yours.swap + en.turn.yours.swapSub,
			en.turn.yours.save,
			en.turn.leave + en.line.outKept,
			en.line.menuRemoveFromLine
		]);
		const shot = { animations: 'disabled' as const, fullPage: true };
		await expect(page).toHaveScreenshot(`your-song-${w}x${h}.png`, shot);

		const remove = p.getByRole('button', { name: en.line.menuRemoveFromLine });
		await remove.click();
		const removeAsk = p.getByRole('group', { name: en.turn.yours.removeAsk('Valerie') });
		await expect(removeAsk).toBeVisible();
		await expect(removeAsk.locator('[data-cancel]')).toBeFocused();
		await expect(removeAsk.getByRole('button', { name: en.line.menuRemove, exact: true })).toBeVisible();
		await expect(page).toHaveScreenshot(`your-song-remove-${w}x${h}.png`, shot);
		await removeAsk.locator('[data-cancel]').click();
		await expect(removeAsk).toHaveCount(0);
		await expect(remove).toBeVisible();

		await p.getByRole('button', { name: LEAVE }).click();
		const leaveAsk = p.getByRole('group', { name: en.turn.yours.leaveAsk });
		await expect(leaveAsk.getByRole('button', { name: en.turn.yours.leaveYes, exact: true })).toBeVisible();
		await expect(page).toHaveScreenshot(`your-song-leave-${w}x${h}.png`, shot);
		await page.keyboard.press('Escape');
		await expect(leaveAsk).toHaveCount(0);
		await expect(page).toHaveURL(/\/you\/song\/turn-sam-valerie$/);
	});

test('a phone keeps Your song as it was: no Leave row, Remove at once', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/now?at=theo');
	await page.getByRole('link', { name: en.turn.yours.open('Valerie') }).click({ timeout: 15_000 });
	await expect(page.locator(PAGE).getByRole('button', { name: LEAVE })).toHaveCount(0);
	await expect(page.locator(PAGE).getByRole('button', { name: en.line.menuRemoveFromLine })).toBeVisible();
});

for (const [w, h] of SIZES)
	test(`spot-song-report: at ${w}×${h} the song's ⋯ Report is a centre page; Back is the song again`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await wide(page, w, h, '/?at=arrive&state=joined');
		await page.locator('[data-shelf] [data-song-card="tile"] .open').first().click();
		const sheet = page.locator('[data-region="song-sheet"]');
		await expect(sheet).toBeVisible({ timeout: 10_000 });
		const title = (await sheet.getByRole('heading').first().textContent())?.trim() ?? '';
		await sheet.getByRole('button', { name: en.song.more(title) }).click();
		await sheet.getByRole('menuitem', { name: en.song.report.open }).click();
		await expect(page).toHaveURL(/\/song\/[^/]+\/report$/);
		const report = page.locator(REPORT);
		await expect(report).toBeVisible();
		await expect(page.locator('[data-region="report-sheet"]')).toHaveCount(0);
		await expect(page.locator('[data-centre-page] h1')).toHaveText(title);
		// Send waits for a reason.
		const send = report.getByRole('button', { name: en.song.report.send });
		await expect(send).toBeDisabled();
		await report.getByRole('radio').first().click();
		await expect(send).toBeEnabled();
		await expect(page).toHaveScreenshot(`song-report-${w}x${h}.png`, { animations: 'disabled' });
		await page.locator('[data-centre-page]').getByRole('button', { name: en.nav.back }).first().click();
		await expect(sheet).toBeVisible();
	});

test('spot-now-report: Report from Now in place is the centre page "Report a problem"; Back is Now', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await wide(page, 1180, 820, '/?at=theo&host=none');
	await page.getByRole('button', { name: 'Mr Brightside. Open Now' }).click();
	const nowv = page.locator('[data-region="now-in-place"]');
	await nowv.getByRole('button', { name: en.song.page.report }).click();
	await expect(page).toHaveURL(/\/song\/[^/]+\/report\?from=now$/);
	await expect(page.locator(REPORT)).toBeVisible();
	await expect(page.locator('[data-centre-page] h1')).toHaveText(en.song.page.report);
	await expect(page).toHaveScreenshot('now-report-1180x820.png', { animations: 'disabled' });
	await page.goBack();
	await expect(nowv).toBeVisible();
});

test('a cold /song/…/report on the canvas is the centre page, not the dialog', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await wide(page, 1180, 820, '/song/creep/report?at=arrive&state=joined');
	await expect(page.locator(REPORT)).toBeVisible();
	await expect(page.locator('[data-region="report-sheet"]')).toHaveCount(0);
});

const SAVE = '[data-region="save-page"]';
const DUET = '[data-region="duet-page"]';
const noSheets = async (page: Page) => {
	await expect(page.locator('[data-region="duet-sheet"]')).toHaveCount(0);
	await expect(page.getByRole('dialog')).toHaveCount(0);
};

for (const [w, h] of SIZES)
	test(`spot-duet-who, spot-save: at ${w}×${h} Your song's Sing it with someone and Save are centre pages; Back is Your song`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await yourSong(page, w, h);
		const actions = page.locator(`${PAGE} [data-region="your-song-actions"]`);
		await actions.getByRole('button', { name: en.duet.who.label }).click();
		// The ask goes on Sam's own turn, already in the line.
		await expect(page).toHaveURL(/\/search\/song\/[^/]+\/duet\?turn=turn-sam-valerie$/);
		await expect(page.locator(DUET)).toBeVisible();
		await expect(page.locator('[data-centre-page] h1')).toHaveText('Valerie');
		await noSheets(page);
		await page.goBack();
		await expect(page).toHaveURL(/\/you\/song\/turn-sam-valerie$/);

		await actions.getByRole('button', { name: en.turn.yours.save }).click();
		await expect(page).toHaveURL(/\/search\/song\/[^/]+\/save$/);
		await expect(page.locator(SAVE)).toBeVisible();
		await noSheets(page);
		await page.locator('[data-centre-page]').getByRole('button', { name: en.nav.back }).first().click();
		await expect(page).toHaveURL(/\/you\/song\/turn-sam-valerie$/);
	});

test("the song sheet's Save on the canvas is the Save page; Back is the song again", async ({ world }) => {
	const page = await world.openPhone('Sam');
	await wide(page, 1180, 820, '/?at=arrive&state=joined');
	await page.locator('[data-shelf] [data-song-card="tile"] .open').first().click();
	const sheet = page.locator('[data-region="song-sheet"]');
	await expect(sheet).toBeVisible({ timeout: 10_000 });
	await sheet.getByRole('button', { name: en.song.saveTo }).click();
	await expect(page).toHaveURL(/\/search\/song\/[^/]+\/save$/);
	await expect(page.locator(SAVE)).toBeVisible();
	await page.goBack();
	await expect(sheet).toBeVisible();
});

for (const [path, region] of [
	['/save/creep', SAVE],
	['/duet/creep', DUET]
] as const)
	test(`a cold ${path} on the canvas is its centre page, on the load's own entry`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await wide(page, 1180, 820, `${path}?at=arrive&state=joined`);
		await expect(page.locator(region)).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`/search/song/creep/${path.split('/')[1]}`));
		await noSheets(page);
	});
