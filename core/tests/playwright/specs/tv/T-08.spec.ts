// T-08 Test screen (#2118, screens/tv/T-08 §11): the layout at 960 × 540, the text fit and its floors at both font
// scales, the tone through the page's one AudioContext, no notices even when queued, the D-pad, the §12.1a row with
// the pulse and at rest, and the words against the prototype. The throttled trace is tv-perf/T-08.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { tvBudget, tvQuality, TV_DPR, TV_SCALES, TV_VIEWPORT, setTvScale } from '../../world/tv';
import { TV_SCREENS } from '../../world/tv-screens';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const T08 = TV_SCREENS.find((s) => s.id === 'T-08')!;
const px = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
const ring = (page: Page) => page.locator('.test .ring');

test('T-08 layout: ring 120, current sample 48 px, dim 32, smallest 24; QR top-right, content from y 120', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-08' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-08');
		const box = await ring(tv.page).boundingBox();
		expect(box?.width).toBeCloseTo(120, 0);
		expect(box?.height).toBeCloseTo(120, 0);
		expect(await px(tv.page, ".ly[data-role='cur']")).toBeCloseTo(48, 1);
		expect(await px(tv.page, ".ly[data-role='next']")).toBeCloseTo(32, 1);
		expect(await px(tv.page, '.small')).toBeCloseTo(24, 1);
		expect(await px(tv.page, '.test .title')).toBeCloseTo(32, 1);
		// The first words in the sung colour, the rest not: a static still, no wipe running.
		const sung = await tv.page.locator(".ly[data-role='cur'] .row").first().locator('.ly-wipe').boundingBox();
		const row = await tv.page.locator(".ly[data-role='cur'] .row").first().boundingBox();
		expect(sung!.width).toBeGreaterThan(0);
		expect(sung!.x + sung!.width).toBeLessThan(row!.x + row!.width * 0.75);
		const top = await tv.page
			.locator('.tone, .sizes')
			.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
		for (const y of top) expect(y).toBeGreaterThanOrEqual(120 - 0.5);
		// The SHARED corner plate (#4247), as on T-02, T-03, T-05: top-right at y 27, the "Join" / code label beside the QR.
		const corner = tv.page.locator('.test > [data-corner-qr]');
		const qr = await corner.boundingBox();
		expect(qr!.x + qr!.width).toBeCloseTo(960 - 48, 0);
		expect(qr!.y).toBeCloseTo(27, 0);
		expect(Math.abs(qr!.height - 77)).toBeLessThanOrEqual(4);
		await expect(corner.locator('[data-corner-label]')).toContainText('Join');
		await expect(corner.locator('[data-tv-code]')).toHaveText(/^[A-Z]{4} \d{2}$/);
		await tv.page.screenshot({ path: testInfo.outputPath('t08-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-08 text fit at ×${scale}: fits, floors hold on the samples; at 1.3 the dim sample gives way first`, async ({
		world,
		browser
	}, testInfo) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-08', scale });
		await watchQuality(tv.page);
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-08');
			// The fit runs a frame after a change.
			await tv.page.waitForTimeout(200);
			expect(await tvQuality(tv.page)).toEqual([]);
			const dim = tv.page.locator(".ly[data-role='next']");
			if (scale === 1) await expect(dim).toBeVisible();
			else await expect(dim).toBeHidden();
			// The ask and the samples the room reads always show; the kicker gives way after the dim sample.
			for (const sel of ['.ring', '.test .title', '.test .body', ".ly[data-role='cur']", '.small'])
				await expect(tv.page.locator(sel).first(), sel).toBeVisible();
			// TVS-36's floors on the size check itself: nothing under 20 px, sentences not under 24.
			expect(await px(tv.page, '.small')).toBeGreaterThanOrEqual(24);
			expect(await px(tv.page, ".ly[data-role='cur']")).toBeGreaterThanOrEqual(20);
			await tv.page.screenshot({ path: testInfo.outputPath(`t08-x${scale}.png`) });
		} finally {
			await tv.close();
		}
	});

test('T-08 tone (TV-35): played by an AudioBufferSourceNode on entry, no <audio> made; the ring pulses, then rests', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'doors',
		motion: 'no-preference',
		init: () => {
			const w = window as unknown as { __tone: { starts: number; audios: number } };
			w.__tone = { starts: 0, audios: 0 };
			const start = AudioBufferSourceNode.prototype.start;
			AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
				w.__tone.starts++;
				return start.apply(this, a);
			};
			const make = Document.prototype.createElement;
			Document.prototype.createElement = function (this: Document, name: string, o?: ElementCreationOptions) {
				if (String(name).toLowerCase() === 'audio') w.__tone.audios++;
				return make.call(this, name, o);
			} as typeof make;
			const A = window.Audio;
			window.Audio = function (src?: string) {
				w.__tone.audios++;
				return new A(src);
			} as unknown as typeof Audio;
		}
	});
	const spy = () =>
		tv.page.evaluate(() => (window as unknown as { __tone: { starts: number; audios: number } }).__tone);
	try {
		const before = (await spy()).starts;
		await tv.load('doors', 'T-08');
		await expect(tv.root).toHaveAttribute('data-screen', 'T-08');
		await expect.poll(async () => (await spy()).starts).toBeGreaterThan(before);
		await expect(ring(tv.page)).toHaveAttribute('data-tone', 'on');
		const s = await spy();
		expect(s.audios).toBe(0);
		expect(await tv.page.locator('audio').count()).toBe(0);

		// While it plays: the pulse is the one animation, on the ring, transform and opacity only, within the row. The
		// scene's own flicker-on (TvApp, #4145) is the scene in, a transient counted apart; it ends first (#4239).
		await tv.page.evaluate(() =>
			Promise.all(
				document
					.querySelector('main.scene')!
					.getAnimations()
					.map((a) => a.finished)
			)
		);
		await expect(ring(tv.page)).toHaveAttribute('data-tone', 'on');
		const anims = await tv.page.evaluate(() =>
			document.getAnimations().map((a) => {
				const fx = a.effect as KeyframeEffect;
				return {
					on: (fx.target as Element).className,
					pseudo: fx.pseudoElement,
					props: [...new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
						(p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)
					)
				};
			})
		);
		expect(anims).toHaveLength(1);
		expect(anims[0]!.on).toContain('ring');
		expect(anims[0]!.pseudo).toBe('::before');
		expect(anims[0]!.props.sort()).toEqual(['opacity', 'transform']);
		expect(await tvBudget(tv.page, { ...T08.budget, sampleMs: 400 })).toEqual([]);

		// At rest once the tone is over: nothing runs, and the screen promotes nothing of its own. The one layer left is
		// the fixed `.frame` over the root scroller (`Overlap`), which every new-TV screen has, T-01 at rest included.
		await expect(ring(tv.page)).toHaveAttribute('data-tone', 'off', { timeout: 4_000 });
		expect(await tv.page.evaluate(() => document.getAnimations().length)).toBe(0);
		expect(await tvBudget(tv.page, { maxDom: T08.budget.maxDom, maxLayers: 1, maxAnimations: 0 })).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('T-08 reduced motion: the tone plays, the ring stays still', async ({ world, browser }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-01' });
	try {
		await tv.load('doors', 'T-08');
		await expect(ring(tv.page)).toHaveAttribute('data-tone', 'on');
		expect(await tv.page.evaluate(() => document.getAnimations().length)).toBe(0);
	} finally {
		await tv.close();
	}
});

test('T-08 shows no notice or band, even with them queued (T-09 shows the same queue); nothing to focus', async ({
	world,
	browser
}) => {
	const ctx = await browser.newContext({
		baseURL: world.baseURL,
		viewport: TV_VIEWPORT,
		deviceScaleFactor: TV_DPR,
		reducedMotion: 'reduce'
	});
	const page = await ctx.newPage();
	// Every snapshot the server sends this TV carries a live room notice and a band notice.
	await page.routeWebSocket(/\/ws\?role=tv/, (ws) => {
		const server = ws.connectToServer();
		ws.onMessage((m) => server.send(m));
		server.onMessage((m) => {
			if (typeof m !== 'string' || !m.startsWith('{"t":"snapshot"')) return ws.send(m);
			const f = JSON.parse(m) as { room: { notices: unknown[]; people: Record<string, unknown> } };
			const by = Object.keys(f.room.people)[0];
			const at = new Date().toISOString();
			const expiresAt = new Date(Date.now() + 120_000).toISOString();
			f.room.notices = [
				{ id: 'n-line', key: 'notice.line', ...(by && { by: { singerId: by } }), at, expiresAt },
				{ id: 'n-skip', key: 'notice.skip', ...(by && { by: { singerId: by } }), at, expiresAt }
			];
			ws.send(JSON.stringify(f));
		});
	});
	const load = async (at: string, state: string, screen: string) => {
		const res = await fetch(`${world.baseURL}/api/dev/fixture`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: world.baseURL },
			body: JSON.stringify({ at, state })
		});
		expect(res.status).toBe(200);
		await expect(page.locator('main.scene')).toHaveAttribute('data-screen', screen);
	};
	try {
		await page.goto(`/tv?ui=next&at=arrive&state=T-09/peak`);
		await expect(page.locator('main.scene')).toHaveAttribute('data-connection', 'online');
		await setTvScale(page, 1);
		// The premise: the same queue shows on a screen that has a notice row.
		await load('arrive', 'T-09/peak', 'T-09');
		await expect(page.locator('[data-notice]').first()).toBeVisible();
		await load('arrive', 'T-08', 'T-08');
		await expect(page.locator('[data-notice]')).toHaveCount(0);
		await expect(page.locator('[data-band], .band, .host-chip')).toHaveCount(0);
		// TVS-33: nothing to focus; focus stays on the body.
		const focusable = await page.evaluate(
			() =>
				document.querySelectorAll(
					'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
				).length
		);
		expect(focusable).toBe(0);
		await page.keyboard.press('ArrowDown');
		expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
	} finally {
		await ctx.close();
	}
});

test('T-08 parity (QA-07): the title, body, kicker, smallest sentence and samples are the prototype’s words', async ({
	world,
	browser
}) => {
	const design = join(import.meta.dirname, '../../../parity/design/prototypes/app');
	const js = readFileSync(join(design, 'tv/tv.js'), 'utf8');
	const r = /R\['T-08'\] = function \(\) \{([\s\S]*?)\n {2}\};/.exec(js)![1]!;
	const words = [...r.matchAll(/>([^<>'+]{8,})</g)].map((m) => m[1]!.replace(/\\'/g, "'"));
	const party = readFileSync(join(design, 'shared/party.js'), 'utf8');
	const lyrics = [.../var lyrics = \[([\s\S]*?)\];/.exec(party)![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-08' });
	try {
		const flat = (sel: string) =>
			tv.page.locator(sel).evaluate((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim());
		const app = {
			title: await flat('.test .title'),
			body: await flat('.test .body'),
			kicker: await flat('.kicker'),
			small: await flat('.small'),
			cur: (await tv.page.locator(".ly[data-role='cur'] .ly-base").allTextContents()).join(' '),
			next: (await tv.page.locator(".ly[data-role='next'] .ly-base").allTextContents()).join(' ')
		};
		expect([app.title, app.body, app.kicker, app.small]).toEqual(words);
		expect([app.cur, app.next]).toEqual(lyrics.slice(0, 2));
	} finally {
		await tv.close();
	}
});

test('T-08 is registered with its §12.1a row', () => {
	expect(T08.budget).toEqual(screenBudget('T-08'));
});
