// ENC-NGNOW-005 (now.md yoursong-*) on an ENCORE_FIXTURES=1 build: Your song, pushed from Sam's own row on Now. `theo`
// has Sam's Valerie 3rd, with the prototype's range (yoursong-now, C#3–F#4). The room's acks (the Saved toast, Remove's
// Undo) are probe/your-song.spec.ts's.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const PAGE = '[data-region="push-page"]';

async function open(page: Page, w: number, h: number) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: w, height: h });
	await page.goto('/now?at=theo');
	await page.getByRole('link', { name: en.turn.yours.open('Valerie') }).click({ timeout: 15_000 });
	await expect(page).toHaveURL(/\/you\/song\/turn-sam-valerie$/);
	await expect(page.locator(PAGE).getByRole('heading', { level: 1 })).toContainText('Valerie');
}

test('ENC-NGNOW-005: Sam’s row pushes Your song: Key, Guide, Range and the five actions; Back is Now', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 844);
	const p = page.locator(PAGE);
	await expect(p.getByRole('group', { name: en.turn.sound.key })).toBeVisible();
	// The fixture's guide plays at 0.35, Low's preset.
	await expect(p.getByRole('radio', { name: en.turn.guide.low })).toHaveAttribute('aria-checked', 'true');
	const range = p.getByRole('button', { name: en.turn.sound.rangeAria('C#3', 'F#4') });
	await range.click();
	// The band is the contract's nearest (`voiceBandFor`): C#3–F#4 centres nearer Baritone than the wireframe's Tenor.
	await expect(p.locator('.rbar')).toContainText('Baritone');
	await expect(p.getByText(en.turn.sound.octaves(1.4))).toBeVisible();
	const actions = p.locator('[data-region="your-song-actions"] button');
	await expect(actions).toHaveText([
		en.duet.who.label,
		en.turn.yours.later + en.turn.yours.laterSub,
		en.turn.yours.swap + en.turn.yours.swapSub,
		en.search.menu.save,
		en.line.menuRemoveFromLine
	]);
	await page.getByRole('button', { name: en.nav.back }).click();
	await expect(page).toHaveURL(/\/now\?at=theo$/);
});

test('ENC-NGNOW-005: Sing it with someone opens Who with over Your song; closing it is Your song again', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 844);
	await page.locator(PAGE).getByRole('button', { name: en.duet.who.label }).click();
	await expect(page.locator('[data-region="duet-sheet"]')).toBeVisible();
	await page.goBack();
	await expect(page.locator('[data-region="duet-sheet"]')).toHaveCount(0);
	await expect(page).toHaveURL(/\/you\/song\/turn-sam-valerie$/);
});

test('ENC-NGNOW-005: a cold load with no room yet never says the song is gone', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 844);
	// Accepted and never answered: no snapshot lands, as on an offline cold load.
	await page.routeWebSocket(/\/ws\?role=phone/, () => {});
	await page.reload();
	await expect(page.locator(PAGE)).toBeVisible();
	// Past the S-04 skeleton's 300 ms, so a "gone" note would have drawn by now.
	await page.waitForTimeout(1_000);
	await expect(page.getByText(en.turn.yours.gone)).toHaveCount(0);
	await expect(page.getByText(en.turn.yours.notYours)).toHaveCount(0);
});

// Committed baselines, checked against now.md's `yoursong-now` shots (390 and 360) in the PR that changes them.
for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGNOW-005: Your song at ${w} px matches its baseline`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await open(page, w, h);
		// The dock (mini-player and tabs) floats over the page's last rows and its handle settles late: the shot is the
		// page alone, all of it.
		await page.addStyleTag({ content: '[data-region="nowbar"] { visibility: hidden !important; }' });
		await expect(page).toHaveScreenshot(`your-song-${w}.png`, { animations: 'disabled', fullPage: true });
	});
