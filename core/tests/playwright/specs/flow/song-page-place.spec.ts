// #6227: the Song page's place line is centred, and still has no leading dot ("You'd be 1st · about 1 min"). Sam
// alone with one made song, so the line is the same every run; song-page.spec.ts's busier room masks it in its shots.
import { test, expect } from '../../world/flow-room';

test.use({ madeSongs: 1 });

const WHEN = '[data-region="push-page"] .when';

for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`#6227: the place line at ${w} has no leading dot`, async ({ world }) => {
		test.setTimeout(120_000);
		const sam = await world.openPhone('Sam');
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await sam.setViewportSize({ width: w, height: h });
		await sam.goto('/search/song/01MADE00000000');
		const when = sam.locator(WHEN);
		await expect(when).toHaveText(/^You'd be 1st/, { timeout: 15_000 });
		await expect(when).toHaveScreenshot(`song-place-${w}.png`, { animations: 'disabled' });
	});
