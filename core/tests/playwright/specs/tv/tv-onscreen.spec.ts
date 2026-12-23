// #2558 (D-44 `tvOnScreen` on the new TV) at its defaults, previewed on a fixture build: mid-song the bar, the room
// code alone in the band (the QR is between songs) and Next up only in the last 20 s; between songs the corner QR.
// A phone's change reaching the TV is tests/playwright/specs/probe/tv-onscreen.spec.ts (a fixture room keeps its own
// settings, so a save never reaches it).
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';
import { openTvRoom, soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = 'main.scene[data-screen="T-04"]';

test('mid-song at the defaults: the bar, the code alone, Next up kept back until the last 20 s', async ({
	browser,
	world
}) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	await ctx.addInitScript(soundOn);
	const page = await ctx.newPage();
	try {
		await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
		await page.goto('/tv?ui=next&at=theo');
		await expect(page.locator(STAGE)).toBeVisible();
		await resumeStageAudio(page);
		const band = page.locator(`${STAGE} footer`);
		await expect(band.locator('.track')).toHaveCount(1);
		await expect(band.locator('.join')).toContainText(/[A-Z]{4} \d{2}/);
		await expect(band.locator('.join .qr')).toHaveCount(0);
		await expect(band.locator('.next')).toHaveAttribute('data-mode', 'end');
		// Drawn invisible but painted ahead (#3604), so the switch is opacity only.
		await expect(band.locator('.next')).toHaveCSS('opacity', '0.001');
		// What isn't shown isn't read either.
		await expect(band.locator('.next')).toHaveAttribute('aria-hidden', 'true');
		await expect(page.locator(`${STAGE} .lane .foot`)).toHaveCount(1);
		// The last 20 s: Get ready shows.
		await page.request.post('/api/dev/fixture', { data: { at: 'theo', state: 'T-04/soon' } });
		await expect(band.locator('.next')).toHaveCSS('opacity', '0.999');
		await expect(band.locator('.next')).not.toHaveAttribute('aria-hidden');
		await expect(band.locator('.next .label[data-look="ready"]')).toHaveCSS('opacity', '0.999');
		await expect(band.locator('.next .label[data-look="ready"]')).not.toHaveAttribute('aria-hidden');
		await expect(band.locator('.next .label[data-look="next"]')).toHaveCSS('opacity', '0.001');
		await expect(band.locator('.next .label[data-look="next"]')).toHaveAttribute('aria-hidden', 'true');
	} finally {
		await ctx.close();
	}
});

test('between songs at the defaults: the corner QR', async ({ browser, world }) => {
	// A room song's T-03 (a singer's is the You're up splash, which wears no join for its 8 s, #6053).
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03/room' });
	try {
		await expect(tv.page.locator('main.scene[data-screen="T-03"] [data-corner-qr] .plate')).toBeVisible();
	} finally {
		await tv.close();
	}
});
