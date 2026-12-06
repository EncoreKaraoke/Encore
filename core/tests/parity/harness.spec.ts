// The parity harness itself: QA-02 serving, QA-03 fonts, QA-04 Dev chrome (ENC-FND-006), app-side skips (ENC-FND-007).
import { expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCore } from '../playwright/world/core';
import { SCREEN_MAX_DIFF, appFonts, appSkipReason, hideDevChrome, injectAppFonts } from './harness';
import { matchShot } from './match';

const PROTO = `http://127.0.0.1:${process.env.ENCORE_PARITY_PORT}`;

/** Whether a TCP connect to host:port is accepted. */
function accepts(host: string, port: number): Promise<boolean> {
	return new Promise((done) => {
		const sock = connect({ host, port, timeout: 2_000 });
		const end = (ok: boolean) => {
			sock.destroy();
			done(ok);
		};
		sock.once('connect', () => end(true));
		sock.once('error', () => end(false));
		sock.once('timeout', () => end(false));
	});
}

/** Every address of this host that is not loopback; `::1` too, which a wildcard dual-stack bind would answer. */
const otherAddresses = (): string[] => [
	'::1',
	...Object.values(networkInterfaces())
		.flat()
		.filter((a) => a && !a.internal)
		.map((a) => a!.address)
];

async function expectLoopbackOnly(port: number): Promise<void> {
	expect(await accepts('127.0.0.1', port)).toBe(true);
	for (const host of otherAddresses()) expect(await accepts(host, port), `reachable on ${host}`).toBe(false);
}

test("ENC-QA-031 a screen's parity diff over its threshold fails the pair; one under it passes", async ({ page }) => {
	// 100 × 100 px: a 20 × 10 block is 2 % of the pixels, over SCREEN_MAX_DIFF (1 %); a 5 × 10 block is 0.5 %.
	await page.setViewportSize({ width: 100, height: 100 });
	const shot = async (w: number) => {
		await page.setContent(
			`<body style="margin:0;background:#fff"><i style="position:absolute;width:${w}px;height:10px;background:#000"></i>`
		);
		return page.screenshot();
	};
	const expected = await shot(0);
	expect(SCREEN_MAX_DIFF).toBe(0.01);
	const under = await shot(5);
	expect(() => matchShot(test.info(), 'qa031-under.png', expected, under, SCREEN_MAX_DIFF)).not.toThrow();
	const over = await shot(20);
	expect(() => matchShot(test.info(), 'qa031-over.png', expected, over, SCREEN_MAX_DIFF)).toThrow();
});

test('QA-02 the prototype server binds to 127.0.0.1 only', async () => {
	await expectLoopbackOnly(Number(process.env.ENCORE_PARITY_PORT));
});

test('QA-02 the app server binds to 127.0.0.1 only', async () => {
	const mediaDir = mkdtempSync(join(tmpdir(), 'enc-parity-media-'));
	const core = await startCore({ mediaDir });
	try {
		await expectLoopbackOnly(Number(new URL(core.baseURL).port));
	} finally {
		await core.stop();
		rmSync(mediaDir, { recursive: true, force: true });
	}
});

test('QA-01 an app pair whose route 404s, or that still serves an old screen, is skipped', async ({ page }) => {
	const mediaDir = mkdtempSync(join(tmpdir(), 'enc-parity-media-'));
	const core = await startCore({ mediaDir });
	try {
		const missing = `${core.baseURL}/no-such-parity-route`;
		expect(await appSkipReason(page, missing)).toBe(`app route 404: ${missing}`);
		// `/` is the new home since switch group 1 (#2000), so it does not skip.
		expect(await appSkipReason(page, `${core.baseURL}/`)).toBeNull();
		// S-03's own pair: its 404 is the screen under test, so it does not skip as a missing route. /tv still draws the
		// old page, so there it skips as an old screen.
		expect(await appSkipReason(page, missing, 'S-03')).toBeNull();
		const tv = `${core.baseURL}/tv/no-such-parity-route`;
		expect(await appSkipReason(page, tv, 'S-03')).toBe(`not the new screen yet: ${tv}`);
	} finally {
		await core.stop();
		rmSync(mediaDir, { recursive: true, force: true });
	}
});

test('QA-01 an app pair whose new screen errors fails, never skips', async ({ page }) => {
	const mediaDir = mkdtempSync(join(tmpdir(), 'enc-parity-media-'));
	const core = await startCore({ mediaDir });
	try {
		// A screen whose load throws: SvelteKit answers 500 with its error page, which has no [data-ui="enc"].
		const broken = `${core.baseURL}/parity-broken-screen`;
		await page.route(broken, (r) => r.fulfill({ status: 500, contentType: 'text/html', body: '<h1>500</h1>' }));
		await expect(appSkipReason(page, broken)).rejects.toThrow(`app route ${broken} answered 500`);
	} finally {
		await core.stop();
		rmSync(mediaDir, { recursive: true, force: true });
	}
});

test('QA-02 the prototype server never reads outside the pinned copy', async ({ request }) => {
	expect((await request.get(`${PROTO}/SOURCE`)).ok()).toBe(true);
	expect((await request.get(`${PROTO}/%2e%2e/harness.ts`)).status()).toBe(404);
	expect((await request.get(`${PROTO}/..%2f..%2fpackage.json`)).status()).toBe(404);
});

const ROUTES = [
	{ name: 'client', path: '/prototypes/app/client/?at=theo', viewport: { width: 390, height: 844 } },
	{ name: 'admin', path: '/prototypes/app/admin/', viewport: { width: 1280, height: 800 } }
];

for (const r of ROUTES) {
	test(`QA-03 QA-04 smoke: ${r.name} prototype opens with the app's fonts, no Dev chrome, 0 JS errors`, async ({
		page
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
		await page.setViewportSize(r.viewport);
		await page.goto(PROTO + r.path);
		await injectAppFonts(page);
		await hideDevChrome(page);

		const fonts = appFonts();
		const css = await page.evaluate(() => {
			const root = getComputedStyle(document.documentElement);
			return {
				sign: root.getPropertyValue('--enc-font-family-sign').trim(),
				body: root.getPropertyValue('--enc-font-family-body').trim(),
				bodyFont: getComputedStyle(document.body).fontFamily
			};
		});
		expect(css.sign).toBe(fonts.sign);
		expect(css.body).toBe(fonts.body);
		expect(css.bodyFont.replace(/["']/g, '')).toBe(fonts.body.replace(/["']/g, '').replace(/\s*,\s*/g, ', '));
		await expect(page.locator('#devt')).toBeHidden();
		await expect(page.locator('#devp')).toBeHidden();
		await expect(page.locator('figure.device .sbar')).toHaveCount(r.name === 'client' ? 1 : 0);
		if (r.name === 'client') await expect(page.locator('figure.device .sbar')).toBeHidden();
		expect(errors).toEqual([]);
	});
}
