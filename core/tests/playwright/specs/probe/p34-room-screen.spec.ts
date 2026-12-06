// P34 PR 2, on the new TV: a copy is a room screen. Mid-song a second /tv shows the TV's stage (T-04) with the join in
// its bottom band as on the TV, plays nothing, and has nothing on it to press (tenet 6): no press of any kind on it
// sends `tv:claim`, and the seat and the sound stay on the TV. `SHOT_DIR=<dir>` also writes each screen's frame.
// Not ported: the old TV's copy chip ("This screen is quiet" / Make this the TV, its 20 s and 10 s timers, its place in
// the lobby, "The TV is reconnecting...") and the claim a press once it is up made. The new TV has no chip and no
// claim; a second screen's role comes from Room > Screens (T-13, T-14, T-15). Nor the phone-shaped copy's corner and
// reel: the new TV is one 16:9 stage, and a guest reads along on T-14.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { readySong, queueReady } from '../../world/actors';
import { playedMedia, trackMedia } from '../../world/media';
import { soundOn } from '../../world/tv-room';
import type { Browser, CDPSession, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

async function openScreen(browser: Browser, world: World, real = false, touch = false): Promise<Page> {
	const ctx = await browser.newContext({
		viewport: { width: 1920, height: 1080 },
		baseURL: world.baseURL,
		hasTouch: touch
	});
	if (real) {
		await ctx.addCookies([world.tvCookie]);
		await ctx.addInitScript(soundOn);
	}
	await trackMedia(ctx);
	const page = await ctx.newPage();
	// Every `tv:claim` this page sends, counted on its way out.
	await page.addInitScript(() => {
		const w = window as unknown as PressLog;
		w.__claims = 0;
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (d) {
			if (typeof d === 'string' && d.includes('"tv:claim"')) w.__claims++;
			return send.call(this, d);
		};
	});
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	return page;
}
type PressLog = { __claims: number };
const claims = (p: Page) => p.evaluate(() => (window as unknown as PressLog).__claims);
/** Whether the page's song is playing: only the room's TV plays one. */
const playing = async (p: Page) => (await playedMedia(p)).some((m) => !m.paused);

/** One input, sent `at` ms after the press began with `timestamp` as its input time. A `late` one also reaches the
 *  page 700 ms behind, as on a busy TV. */
type Input = { send: (cdp: CDPSession, timestamp: number) => Promise<unknown>; at: number; late?: boolean };
/** Sends a press stamped with its own input times, however late the host delivers it (#1225). */
async function press(p: Page, inputs: Input[]) {
	const cdp = await p.context().newCDPSession(p);
	const t0 = Date.now() / 1000;
	for (const i of inputs) {
		if (i.late) await p.waitForTimeout(700);
		await i.send(cdp, t0 + i.at / 1000);
	}
	await cdp.detach();
	// Every input is handled, and any click it made, by the page's second frame after the last one.
	await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
const tap = ({ x, y }: { x: number; y: number }, at: number, late = false): Input[] => [
	{
		send: (cdp, timestamp) =>
			cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp }),
		at,
		late
	},
	{
		send: (cdp, timestamp) => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp }),
		at: at + 50
	}
];
const click = ({ x, y }: { x: number; y: number }, at: number, clickCount = 1, late = false): Input[] =>
	(['mousePressed', 'mouseReleased'] as const).map((type, i) => ({
		send: (cdp, timestamp) =>
			cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount, timestamp }),
		at: at + i * 50,
		late: i === 0 && late
	}));
const KEYS = { Enter: [13, '\r'], ' ': [32, ' '], ArrowDown: [40, ''], ArrowRight: [39, ''] } as const;
const key = (k: keyof typeof KEYS, at: number, late = false): Input[] => {
	const [windowsVirtualKeyCode, text] = KEYS[k];
	const code = k === ' ' ? 'Space' : k;
	return [
		{
			send: (cdp, timestamp) =>
				cdp.send('Input.dispatchKeyEvent', {
					type: 'keyDown',
					key: k,
					code,
					windowsVirtualKeyCode,
					...(text ? { text } : {}),
					timestamp
				}),
			at,
			late
		},
		{
			send: (cdp, timestamp) =>
				cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode, timestamp }),
			at: at + 50
		}
	];
};
const shot = async (page: Page, name: string) => {
	if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};

/** The room's TV first (so it holds the seat), then copies, and Ana's song on every stage. */
async function stage(browser: Browser, world: World, copies: { touch?: boolean }[]) {
	const tv = await openScreen(browser, world, true);
	await expect(tv.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	const pages: Page[] = [];
	for (const c of copies) pages.push(await openScreen(browser, world, false, c.touch));
	const ana = await world.openPhone('Ana');
	await readySong(world, ana, 'caroline');
	await queueReady(ana, 'caroline');
	for (const p of [tv, ...pages]) await expect(p.locator(STAGE)).toBeVisible({ timeout: 60_000 });
	await expect.poll(() => playing(tv), { timeout: 15_000 }).toBe(true);
	return { tv, copies: pages };
}

test('a copy mid-song is a room screen: the stage, its join in the band as on the TV, and nothing to press', async ({
	browser,
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 90 });
	try {
		const {
			tv,
			copies: [copy]
		} = await stage(browser, world, [{}]);
		if (!copy) throw new Error('no copy');
		for (const p of [tv, copy]) await expect(p.locator(`${STAGE} footer.band .join`)).toBeVisible();
		await expect(copy.locator('[data-ui="enc-tv"] button'), 'a copy asks to be pressed').toHaveCount(0);
		await shot(copy, 'copy-1920-idle');
		await shot(tv, 'tv-1920');
		// A tap changes nothing: no claim, no button, no sound; the seat and the song stay on the TV.
		await copy.mouse.click(960, 540);
		await copy.waitForTimeout(1_000);
		expect(await claims(copy), 'a tap on a copy claimed the TV').toBe(0);
		await expect(copy.locator('[data-ui="enc-tv"] button')).toHaveCount(0);
		expect(await playing(copy), 'the copy plays the song').toBe(false);
		expect(await playing(tv), 'the TV stopped playing').toBe(true);
		await shot(copy, 'copy-1920-tap');
	} finally {
		await worker.stop();
	}
});

// The review of #1195 on the old TV: a quick press, a double press and a remote's keys reach a busy TV late. On the
// new TV a copy has nothing to claim with, so none of them may send `tv:claim` or move the seat.
test('no press on a copy claims the TV', async ({ browser, world }) => {
	test.setTimeout(300_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const {
			tv,
			copies: [mouse, touch]
		} = await stage(browser, world, [{}, { touch: true }]);
		if (!mouse || !touch) throw new Error('no copies');
		const at = { x: 960, y: 540 };
		const cases: [string, Page, Input[]][] = [
			['a mouse click', mouse, click(at, 0)],
			['a touch tap', touch, tap(at, 0)],
			['a mouse double click', mouse, [...click(at, 0), ...click(at, 120, 2, true)]],
			['a touch double tap', touch, [...tap(at, 0), ...tap(at, 120, true)]],
			['Enter', mouse, key('Enter', 0)],
			['Space', mouse, key(' ', 0)],
			[
				'a remote: ArrowDown, ArrowRight, Enter',
				mouse,
				[...key('ArrowDown', 0), ...key('ArrowRight', 60, true), ...key('Enter', 120)]
			]
		];
		for (const [name, p, inputs] of cases) {
			const before = await claims(p);
			await press(p, inputs);
			expect((await claims(p)) - before, `${name} on a copy sent a claim`).toBe(0);
			expect(await playing(p), `${name} made the copy play`).toBe(false);
		}
		expect(await playing(tv), 'the TV stopped playing').toBe(true);
	} finally {
		await worker.stop();
	}
});
