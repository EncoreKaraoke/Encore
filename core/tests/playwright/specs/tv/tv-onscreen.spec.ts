// #2558 (D-44 `tvOnScreen` on the new TV) at its defaults, previewed on a fixture build: mid-song the header's thread,
// the room code alone in its anchor (the QR is between songs) and Get ready only in the last 20 s (#6054); between
// songs the corner QR.
// A phone's change reaching the TV is tests/playwright/specs/probe/tv-onscreen.spec.ts (a fixture room keeps its own
// settings, so a save never reaches it).
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';
import { openTvRoom, soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = 'main.scene[data-screen="T-04"]';

test('mid-song at the defaults: the thread, the code alone, Get ready kept back until the last 20 s', async ({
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
		// ENC-NGTV-004 (#6054 ruling): the one header carries D-44's flags. The thread fills with the song, the anchor is
		// the code and the count with no QR mark mid-song, and no one is named before the last 20 s.
		const header = page.locator(`${STAGE} [data-tv-header]`);
		await expect(header.locator('.thread .fill')).toHaveCount(1);
		await expect(header.locator('[data-slot="anchor"] .code')).toHaveText(/[A-Z]{4} \d{2}/);
		await expect(header.locator('[data-slot="anchor"] svg')).toHaveCount(0);
		await expect(header).toHaveAttribute('data-word', 'singing');
		await expect(header.locator('[data-then]')).toHaveCount(0);
		await expect(page.locator(`${STAGE} .lane .foot`)).toHaveCount(1);
		// The last 20 s: Get ready and the next singer.
		await page.request.post('/api/dev/fixture', { data: { at: 'theo', state: 'T-04/soon' } });
		await expect(header).toHaveAttribute('data-word', 'getReady');
		await expect(header.locator('[data-slot="word"]')).toHaveText('Get ready');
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
