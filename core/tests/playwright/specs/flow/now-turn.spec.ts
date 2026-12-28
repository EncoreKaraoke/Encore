// ENC-NGNOW-004 (now.md, #5906) on an ENCORE_FIXTURES=1 build: Now leads with Sam's turn. `duet`: Sam's Valerie is next
// after Shallow (AT-NOW-08); `up-after`, Shallow 12 s from its end with the server's `me.upAfter` (#6237, rules.md
// NG-037 test 7); at `theo`, `failed-has-next`: Sam's song couldn't play, Jolene ready behind it (AT-NOW-10);
// `partner-missing`, the duet up with Priya away (now-up-partner); `out-of-line` (now-left-line); at `duet`,
// `deck-ready`: I'm ready said, Priya on stage (now-next-ready); `singing,paused`, Sam's song paused by Alex (now-singing-paused). Committed baselines
// at 390 and 360, checked against those wireframes and now-b-next, now-b-upafter and now-b-failed.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const NOW = '[data-region="now-page"]';
const TURN = '[data-region="now-turn"]';
const HEAD = '[data-now-turn]';

async function open(page: Page, w: number, at: string): Promise<void> {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: w, height: w === 390 ? 844 : 780 });
	await page.goto(`/now?at=${at}`);
	await expect(page.locator(HEAD)).toBeVisible({ timeout: 15_000 });
}

test("AT-NOW-08: next, Now shows Sam's song block with I'm ready, and the line below", async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 'duet');
	const turn = page.locator(TURN);
	await expect(page.locator(HEAD)).toHaveAttribute('data-now-turn', 'next');
	await expect(page.locator(`${HEAD} .big`)).toHaveText(en.nowbar.youreNext);
	await expect(page.locator(`${HEAD} .st`)).toHaveText(/^~\d+ min$/);
	await expect(turn.getByRole('button', { name: en.turn.imReady })).toBeVisible();
	await expect(turn.getByRole('button', { name: en.wide.turn.notYet })).toHaveCount(0);
	// Shallow plays above the card, as one row with its transport.
	await expect(page.locator(`${NOW} .slim`)).toContainText('Shallow');
	const song = turn.locator('[data-region="your-song"]');
	await expect(song).toContainText('Valerie');
	await expect(song.locator('.you')).toHaveText(en.singer.you);
	const rows = turn.locator('[data-region="your-song-actions"]');
	await expect(rows).toContainText(en.duet.who.label);
	await expect(rows).toContainText(en.turn.yours.later);
	await expect(rows).toContainText(en.turn.yours.save);
	await expect(page.locator(`${NOW} [data-part="line"]`)).toBeVisible();
});

test("NG-037 test 7: Shallow still plays and Sam's turn starts after it; the mini-player says so and opens Now on it", async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/?at=duet&state=up-after');
	const bar = page.locator('[data-region="nowbar"]');
	await expect(bar).toContainText('Shallow', { timeout: 15_000 });
	await expect(bar.locator('.l2').first()).toContainText(en.nowbar.upAfter('').trim());
	await bar.locator('button.open').click();
	await expect(page).toHaveURL((u) => u.pathname === '/now');
	await expect(page.locator(HEAD)).toHaveAttribute('data-now-turn', 'upafter');
	await expect(page.locator(`${HEAD} .big`)).toHaveText(en.wide.turn.upAfter);
	await expect(page.locator(`${HEAD} .st`)).toHaveText(/^Shallow ends in 0:\d\d$/);
	await expect(page.locator(`${NOW} .slim`)).toContainText('Shallow');
	const turn = page.locator(TURN);
	await expect(turn.getByRole('button', { name: en.wide.turn.startNow })).toHaveCount(0);
	await expect(turn.getByRole('button', { name: en.turn.imReady })).toHaveCount(0);
	const rows = turn.locator('[data-region="your-song-actions"]');
	await expect(rows).toContainText(en.turn.yours.later);
	await expect(rows).not.toContainText(en.turn.yours.save);
});

test("AT-NOW-10: couldn't play, Now offers Try again, Sing Jolene and Pick another, and keeps the spot", async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 'theo&state=failed-has-next');
	await expect(page.locator(HEAD)).toHaveAttribute('data-now-turn', 'failed');
	await expect(page.locator(`${HEAD} .big`)).toHaveText(en.wide.turn.failed);
	await expect(page.locator(`${HEAD} .st`)).toContainText('you keep your spot');
	const turn = page.locator(TURN);
	await expect(turn.getByRole('button', { name: en.state.tryAgain })).toBeVisible();
	await expect(turn.getByRole('button', { name: en.wide.turn.sing('Jolene') })).toBeVisible();
	await expect(turn.getByRole('button', { name: en.line.minePick })).toBeVisible();
	await expect(turn.locator('[data-region="your-song"]')).toHaveCount(0);
});

test("now-up-partner: Priya isn't here, so Now asks Start anyway or Move us later, with no count and no song block", async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 'theo&state=partner-missing');
	await expect(page.locator(HEAD)).toHaveAttribute('data-now-turn', 'partner');
	await expect(page.locator(`${HEAD} .big`)).toHaveText(en.turn.up.label);
	// No count on this plate: nothing starts by itself while Priya is away (#5162).
	await expect(page.locator(`${HEAD} .st`)).toHaveText(/ with Priya$/);
	await expect(page.locator(`${HEAD} .st b`)).toHaveCount(0);
	const turn = page.locator(TURN);
	await expect(turn.locator('[data-region="turn-partner"]')).toHaveText(en.turn.up.partnerTitle('Priya'));
	await expect(turn.getByRole('button', { name: en.turn.up.startAnyway })).toBeVisible();
	await expect(turn.getByRole('button', { name: en.turn.up.moveLater })).toBeVisible();
	await expect(turn.getByRole('button', { name: en.wide.turn.startNow })).toHaveCount(0);
	await expect(turn.locator('[data-region="your-song"]')).toHaveCount(0);
});

test("now-up-partner: on Priya's phone, Sam away, the plate names Sam", async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 'theo&state=partner-missing-mate');
	await expect(page.locator(HEAD)).toHaveAttribute('data-now-turn', 'partner');
	const turn = page.locator(TURN);
	await expect(turn.locator('[data-region="turn-partner"]')).toHaveText(/ isn't ready\.$/);
	await expect(turn.getByRole('button', { name: en.turn.up.moveLater })).toBeVisible();
});

test("now-next-ready: I'm ready said, Now says who it waits for and offers only I'm not ready after all", async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 'duet&state=deck-ready');
	await expect(page.locator(HEAD)).toHaveAttribute('data-now-turn', 'next');
	const turn = page.locator(TURN);
	await expect(turn.locator('[data-region="turn-ready"]')).toHaveText(en.turn.deck.readyTag('Priya'));
	await expect(turn.getByRole('button', { name: en.turn.imReady })).toHaveCount(0);
	await expect(turn.getByRole('button', { name: en.turn.notReady })).toBeVisible();
	await expect(turn.locator('[data-region="your-song"]')).toContainText('Valerie');
});

test('now-singing-paused: your song paused, Now names who paused it beside the time left', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/now?at=theo&state=singing,paused');
	await expect(page.locator(`${NOW} [data-region="now-paused"]`)).toHaveText(en.turn.singing.paused('Alex'), {
		timeout: 15_000
	});
	await expect(page.locator(HEAD)).toHaveCount(0);
});

test('now-left-line: out of the line, Now keeps the song on stage and offers Get back in', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/now?at=theo&state=out-of-line');
	const out = page.locator('[data-region="now-out"]');
	await expect(out).toContainText(en.nowbar.outKept, { timeout: 15_000 });
	await expect(out.getByRole('button', { name: en.line.getBackIn })).toBeVisible();
	await expect(page.locator(HEAD)).toHaveCount(0);
	// The line's Mine says it too, so on Now it drops its own strip: one Get back in on the page.
	await page.locator(`${NOW} [data-part="line"]`).getByRole('button', { name: /^Mine/ }).click();
	await expect(page.locator('[data-view="mine"]')).toBeVisible();
	await expect(page.locator('[data-region="line-out"]')).toHaveCount(0);
	await expect(page.getByRole('button', { name: en.line.getBackIn })).toHaveCount(1);
});

test('now-left-line: with songs still in the line, Now is not out; Mine alone brings the others back', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 390, height: 844 });
	// Valerie and Total Eclipse wait in the line; Superstition and Zombie are stepped out.
	await page.goto('/now?at=theo&state=out-some');
	await page.locator(`${NOW} [data-part="line"]`).getByRole('button', { name: /^Mine/ }).click();
	const strip = page.locator('[data-region="line-out"]');
	await expect(strip).toContainText(en.line.outSome(2), { timeout: 15_000 });
	await expect(page.locator('[data-region="now-out"]')).toHaveCount(0);
	await expect(page.locator(NOW).getByText(/Out of the line/)).toHaveCount(0);
	await expect(page.getByRole('button', { name: en.line.getBackIn })).toHaveCount(1);
});

for (const w of [390, 360] as const)
	test(`ENC-NGNOW-004: Now next, up after this, couldn't play, partner, out, ready and paused at ${w} px match their baselines`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		// The line's one-time round hint shows on whichever page meets a round marker first: seen already, so the
		// shots don't hang on which one that is.
		await page.addInitScript(() => {
			const r = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as { seenHints?: string[] };
			r.seenHints = [...new Set([...(r.seenHints ?? []), 'round-hint'])];
			localStorage.setItem('enc-device', JSON.stringify(r));
		});
		// Up after this counts the song's time left down; the other lines hold still.
		const shot = (name: string) =>
			expect(page).toHaveScreenshot(`now-turn-${name}-${w}.png`, {
				animations: 'disabled',
				fullPage: true,
				mask: name === 'upafter' ? [page.locator(`${HEAD} .st`)] : []
			});
		await open(page, w, 'duet');
		await shot('next');
		await open(page, w, 'duet&state=up-after');
		await expect(page.locator(HEAD)).toHaveAttribute('data-now-turn', 'upafter');
		await shot('upafter');
		await open(page, w, 'theo&state=failed-has-next');
		await shot('failed');
		await open(page, w, 'theo&state=partner-missing');
		await shot('partner');
		await page.goto('/now?at=theo&state=out-of-line');
		await expect(page.locator('[data-region="now-out"]')).toBeVisible({ timeout: 15_000 });
		await shot('out');
		await open(page, w, 'duet&state=deck-ready');
		await expect(page.locator('[data-region="turn-ready"]')).toBeVisible();
		await shot('ready');
		await page.goto('/now?at=theo&state=singing,paused');
		await expect(page.locator('[data-region="now-paused"]')).toBeVisible({ timeout: 15_000 });
		await shot('paused');
	});
