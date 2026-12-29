// #5495 follow-up: while you sing, the song stays yours to pause, and the line stays in reach. At 320 × 640, on the
// dev server with the fixture door (as g24-sheet.spec): your turn opens the sheet, ✕ and a swipe down give you the
// tabs, Pause and Resume are on the sheet's row and the mini-bar, the bar's handle opens the drawer (the line and its
// controls), and the tabs stay live under the sheet. `G24_MOTION=<dir>` also films the flow, for the PR.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { applyPalette, GIFEncoder, quantize } from '../playwright/world/motion-realtime';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { joinOverHttp } from '../playwright/world/join';
import { blockingFaces } from './faces';
import { en } from '$lib/copy/en';

const MOTION = process.env.G24_MOTION;
const SNAPSHOT = 'tests/component/fixture-snapshot.ts';
const P320 = { width: 320, height: 640 };
const SHEET = '[data-turn-screen="singing"]';
const BAR = '[data-region="nowbar"]';
const pb = en.room.playback;

test.describe.configure({ mode: 'default' });
test.use({ serviceWorkers: 'block', viewport: P320 });

let gallery: Gallery;
let session: [string, string];
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	process.env.ENCORE_FIXTURES = '1';
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame', 'body');
	await context.close();
	session = (await joinOverHttp(gallery.baseURL, 'Sam')).cookie.split('=') as [string, string];
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

/** The fixture door's room for `?at=&state=` over a stand-in socket, as g24-sheet.spec's. `sent` gathers the ops the
 *  phone sends; `restage` sends another fixture state's room, as the stage moving on. */
async function open(page: Page, url: string) {
	await page.context().addCookies([{ name: session[0], value: session[1], url: gallery.baseURL }]);
	await page.route('**/api/tv/turns/*/lyrics', (r) => r.fulfill({ json: { ok: true, data: { lines: [] } } }));
	await blockingFaces(page);
	const q = new URL(url, gallery.baseURL).searchParams;
	const roomOf = (at: string, state: string | null): unknown =>
		JSON.parse(execFileSync('bun', [SNAPSHOT, at, ...(state ? [state] : [])], { encoding: 'utf8' }));
	const sent: string[] = [];
	let socket: { send: (m: string) => void } | null = null;
	let rev = 1;
	await page.routeWebSocket(/\/ws/, (ws) => {
		socket = ws;
		ws.send(
			JSON.stringify({ t: 'snapshot', epoch: 'g24r', rev: 1, room: roomOf(q.get('at') ?? 'theo', q.get('state')) })
		);
		ws.onMessage((m) => {
			const f = JSON.parse(String(m)) as { t: string; t0?: number };
			if (f.t === 'hb') ws.send(JSON.stringify({ t: 'hb', t0: f.t0, at: Date.now() }));
			else sent.push(String(m));
		});
	});
	await page.goto(gallery.baseURL + url);
	await page.locator('main').first().waitFor();
	return {
		sent,
		restage: (at: string, state?: string) =>
			socket?.send(JSON.stringify({ t: 'snapshot', epoch: 'g24r', rev: ++rev, room: roomOf(at, state ?? null) }))
	};
}

const sheet = (page: Page) => page.locator(SHEET);
const tabs = (page: Page) => page.getByRole('navigation', { name: en.nav.label });
const mine = (page: Page) => page.locator(BAR).getByRole('button', { name: /You're singing · \d+:\d\d left\./ });
const handle = (page: Page) => page.locator(`${BAR} button.handle`);
const sentOp = (sent: string[], op: string) => sent.some((m) => m.includes(`"op":"${op}"`));

/** A swipe down the sheet's head by touch, let go past half the height. */
const swipe = (page: Page) =>
	page.locator(`${SHEET} [data-region="turn-top"]`).evaluate(async (node) => {
		const y0 = node.getBoundingClientRect().top + 30;
		const at = (name: string, y: number) =>
			node.dispatchEvent(new PointerEvent(name, { pointerId: 7, pointerType: 'touch', clientY: y, bubbles: true }));
		at('pointerdown', y0);
		for (let y = 20; y <= 420; y += 20) {
			await new Promise((d) => setTimeout(d, 16));
			at('pointermove', y0 + y);
		}
		at('pointerup', y0 + 420);
	});

test('your turn opens the sheet; ✕ gives you the tabs and the mini-bar', async ({ page }) => {
	await open(page, '/turn?at=theo&state=singing');
	await expect(sheet(page)).toBeVisible();
	await sheet(page).getByRole('button', { name: en.state.close, exact: true }).click();
	await expect(sheet(page)).toHaveCount(0);
	await expect(page).toHaveURL(/\/\?|\/$/);
	await expect(tabs(page)).toBeVisible();
	await expect(mine(page)).toBeVisible();
});

test('a swipe down the sheet gives you the tabs too', async ({ page }) => {
	await open(page, '/turn?at=theo&state=singing');
	await expect(sheet(page)).toBeVisible();
	await swipe(page);
	await expect(sheet(page)).toHaveCount(0);
	await expect(tabs(page)).toBeVisible();
});

test("Pause is on the sheet's row and the mini-bar, and Resume once it's paused", async ({ page }) => {
	const room = await open(page, '/?at=theo&state=singing');
	const barPause = page.locator(BAR).getByRole('button', { name: pb.pause, exact: true });
	await expect(barPause).toBeInViewport({ ratio: 1 });
	await expect(page.locator(BAR)).toHaveScreenshot('g24-minibar-pause-320.png', {
		animations: 'disabled',
		mask: [page.locator(`${BAR} .l2`), page.locator(`${BAR} .prog`)]
	});
	await barPause.click();
	await expect.poll(() => sentOp(room.sent, 'play.pause')).toBe(true);

	room.sent.length = 0;
	await mine(page).click();
	const row = sheet(page).locator('[data-region="turn-controls"]');
	await expect(row.getByRole('button', { name: pb.pause, exact: true })).toBeVisible();
	room.restage('theo', 'singing,paused');
	const resume = row.getByRole('button', { name: pb.resume, exact: true });
	await expect(resume).toBeVisible();
	await resume.click();
	await expect.poll(() => sentOp(room.sent, 'play.resume')).toBe(true);
	await sheet(page).getByRole('button', { name: en.state.close, exact: true }).click();
	await expect(page.locator(BAR).getByRole('button', { name: pb.resume, exact: true })).toBeVisible();
});

test("the bar's handle opens Now, with the line, while you sing; the row still opens the lyrics", async ({ page }) => {
	await open(page, '/?at=theo&state=singing');
	await handle(page).click();
	// ENC-NGBE-090: the phone has no drawer; the handle pushes Now, which has the line.
	const now = page.locator('[data-region="now-page"]');
	await expect(now).toBeVisible();
	await expect(now.locator('[data-region="line"]')).toBeAttached();
	await expect(sheet(page)).toHaveCount(0);
	await page.goBack();
	await expect(now).toHaveCount(0);
	await mine(page).click();
	await expect(sheet(page)).toBeVisible();
});

test('the tabs stay live under the sheet, and a tab closes it', async ({ page }) => {
	await open(page, '/?at=theo&state=singing');
	await mine(page).click();
	await expect(sheet(page)).toBeVisible();
	await expect(tabs(page)).toBeInViewport({ ratio: 1 });
	// Nothing of the sheet covers the tabs once it has risen: the sheet, and its row of controls, end above them.
	const bottom = (sel: string) =>
		page
			.locator(sel)
			.first()
			.evaluate((e) => e.getBoundingClientRect().bottom);
	const top = await tabs(page).evaluate((e) => e.getBoundingClientRect().top);
	await expect.poll(() => bottom(SHEET), { message: 'the sheet ends above the tabs' }).toBeLessThanOrEqual(top + 0.5);
	expect(await bottom(`${SHEET} [data-region="turn-controls"]`), 'the row ends above the tabs').toBeLessThanOrEqual(
		top + 0.5
	);
	// And the tabs take the tap: what is under the middle tab is the tab.
	const hit = await tabs(page)
		.getByRole('link', { name: en.nav.search })
		.evaluate((a) => {
			const r = a.getBoundingClientRect();
			return a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
		});
	expect(hit, 'the Search tab is hit-testable under the sheet').toBe(true);
	// The whole screen: the sheet with Pause in its row, over the live tabs.
	await expect(page).toHaveScreenshot('g24-singing-sheet-tabs-320.png', {
		animations: 'disabled',
		mask: [sheet(page).locator('[data-mask="progress"]'), sheet(page).locator('[data-mask="time"]')]
	});
	await tabs(page).getByRole('link', { name: en.nav.search }).click();
	await expect(page).toHaveURL(/\/search/);
	await expect(sheet(page)).toHaveCount(0);
	await expect(mine(page)).toBeVisible();
	// A tab is a new page, not the sheet's entry: Back goes to Room, and the sheet stays shut.
	await page.goBack();
	await expect(sheet(page)).toHaveCount(0);
});

test('film: turn start, close, Pause on the bar, the line, the sheet over live tabs', async ({ page }) => {
	test.skip(!MOTION, 'G24_MOTION films the flow for the PR');
	test.setTimeout(120_000);
	const frames: Buffer[] = [];
	const shot = async (n = 1) => {
		for (let i = 0; i < n; i++) frames.push(await page.screenshot());
	};
	const room = await open(page, '/turn?at=theo&state=singing');
	await expect(sheet(page)).toBeVisible();
	await shot(4);
	await sheet(page).getByRole('button', { name: en.state.close, exact: true }).click();
	await expect(mine(page)).toBeVisible();
	await page.waitForTimeout(400);
	await shot(4);
	await page.locator(BAR).getByRole('button', { name: pb.pause, exact: true }).click();
	room.restage('theo', 'singing,paused');
	await expect(page.locator(BAR).getByRole('button', { name: pb.resume, exact: true })).toBeVisible();
	await shot(4);
	await handle(page).click();
	await expect(page.locator('[data-drawer]')).toBeVisible();
	await page.waitForTimeout(400);
	await shot(4);
	await page.goBack();
	await mine(page).click();
	await expect(sheet(page)).toBeVisible();
	await page.waitForTimeout(400);
	await shot(4);
	await tabs(page).getByRole('link', { name: en.nav.search }).click();
	await expect(page).toHaveURL(/\/search/);
	await page.waitForTimeout(400);
	await shot(4);

	const gif = GIFEncoder();
	for (const f of frames) {
		const png = PNG.sync.read(f);
		const palette = quantize(png.data, 256);
		gif.writeFrame(applyPalette(png.data, palette), png.width, png.height, { palette, delay: 250 });
	}
	gif.finish();
	mkdirSync(MOTION!, { recursive: true });
	writeFileSync(join(MOTION!, 'g24-singer-reach.gif'), gif.bytes());
});
