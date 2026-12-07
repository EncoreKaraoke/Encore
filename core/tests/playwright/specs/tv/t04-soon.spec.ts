// #2890: under D-44's default (`next: end`, Next up only in the last 20 s), a TV loaded cold with 15 s left
// (`T-04/soon`) shows Next up as Get ready from its first paint, with or without the stage audio playing.
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

for (const audio of [true, false])
	test(`a cold load with 15 s left shows Get ready at the defaults (${audio ? 'audio playing' : 'no audio'})`, async ({
		browser,
		world
	}) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
		await ctx.addInitScript(soundOn);
		const page = await ctx.newPage();
		try {
			if (audio) await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
			await page.goto('/tv?ui=next&at=theo&state=T-04/soon');
			await expect(page.locator(STAGE)).toBeVisible();
			if (audio) await resumeStageAudio(page);
			const next = page.locator(`${STAGE} footer .next`);
			await expect(next).toHaveAttribute('data-mode', 'end');
			await expect(next).toBeVisible();
			// The looks switch by opacity and aria-hidden, not visibility (#3604): a label not said is still "visible".
			const ready = next.locator('.label[data-look="ready"]');
			await expect(ready).toHaveCSS('opacity', '0.999');
			await expect(ready).not.toHaveAttribute('aria-hidden');
		} finally {
			await ctx.close();
		}
	});
