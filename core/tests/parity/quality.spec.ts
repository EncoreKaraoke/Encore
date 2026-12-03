// ENC-FND-012: `quality(page)` (05 §4.5) passes on the pinned prototypes, and each check fails its own fixture.
import { expect, test, type Page } from '@playwright/test';
import { hideDevChrome, injectAppFonts } from './harness';
import { FIXTURES } from './quality-fixtures';
import { expectQuality, formatFailures, quality, setBigText, watchQuality, type QualityOptions } from './quality';

const PROTO = `http://127.0.0.1:${process.env.ENCORE_PARITY_PORT}`;

// The prototypes' own names for what the app marks by attribute: the two long phone moments by class
// (DESIGN.md › Motion budget), the shelf rails as `.rail`, and the peak phase's sign "Encore!" (OD-20).
const PROTO_PHONE: QualityOptions = {
	motionExceptions: '[data-motion-exception], .yu.go, .f-on',
	scrollX: '[data-shelf] ul, .rail',
	encoreAllowed: ['Encore!']
};

async function openPrototype(page: Page, path: string, motion: boolean): Promise<void> {
	await page.emulateMedia({ reducedMotion: motion ? 'no-preference' : 'reduce' });
	await watchQuality(page);
	await page.goto(PROTO + path);
	await injectAppFonts(page);
	await hideDevChrome(page);
}

const PHONE = [
	{ width: 390, height: 844 },
	{ width: 320, height: 640 }
];

for (const viewport of PHONE)
	for (const big of [false, true])
		for (const motion of [false, true])
			test(`05 §4.5 quality: client prototype ?at=theo at ${viewport.width} × ${viewport.height}, text ${big ? 130 : 100} %, motion ${motion ? 'on' : 'reduced'}`, async ({
				page
			}) => {
				await page.setViewportSize(viewport);
				await openPrototype(page, '/prototypes/app/client/?at=theo', motion);
				await setBigText(page, big);
				await expectQuality(page, PROTO_PHONE);
			});

// ?at=theo's home has no primary button, so main action in reach is checked on its join screen (G-01, R4A-01).
for (const motion of [false, true])
	test(`05 §4.5 quality: client prototype ?at=theo#join-name at 320 × 640, text 130 %, motion ${motion ? 'on' : 'reduced'}`, async ({
		page
	}) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await openPrototype(page, '/prototypes/app/client/?at=theo#join-name', motion);
		await setBigText(page, true);
		await expect(page.locator('.go .btn-primary')).toBeVisible();
		await expectQuality(page, { ...PROTO_PHONE, mainAction: '.go .btn-primary' });
	});

for (const motion of [false, true])
	test(`05 §4.5 quality: TV prototype ?at=theo, motion ${motion ? 'on' : 'reduced'}`, async ({ page }) => {
		await page.setViewportSize({ width: 1920, height: 1080 });
		// `full` is the prototype's kiosk view: the stage alone, without its controls.
		await openPrototype(page, '/prototypes/app/tv/?at=theo&full', motion);
		await expectQuality(page, { surface: 'tv', encoreAllowed: ['Encore!'] });
	});

for (const [i, f] of FIXTURES.entries())
	test(`quality fixture ${i}: ${f.check === 'clean' ? 'a clean page passes every check' : `${f.check} fails with a readable message`}`, async ({
		page
	}) => {
		await page.setViewportSize({ width: 390, height: 640 });
		await page.emulateMedia({ reducedMotion: f.motion ? 'no-preference' : 'reduce' });
		await page.route('http://quality.test/**', (r) => r.fulfill({ contentType: 'text/html', body: f.html }));
		await watchQuality(page);
		await page.goto('http://quality.test/');
		const failures = await quality(page, f.opts);
		if (f.check === 'clean') return expect(failures, formatFailures(failures)).toEqual([]);
		// Only its own check fails, so the message names the cause.
		expect(
			failures.filter((x) => x.check !== f.check),
			formatFailures(failures)
		).toEqual([]);
		expect(
			failures.map((x) => x.message).some((m) => f.message!.test(m)),
			formatFailures(failures)
		).toBe(true);
	});
