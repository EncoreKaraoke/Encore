// H-03 on an ENCORE_FIXTURES=1 build (#2655): `/room?at=theo` with `state=first`, `first-soft` and `first-ready`, the
// party not started and the server's own checks (fixtures.ts `firstRun`). Reach (AT-01), quality (AT-02), the
// frames for parity (AT-04), Back into Room settings (AT-07's second half) and the instant arrival scroll (AT-11).
// The fixture room reaches open sockets only (D-32), and a real-room frame after a load resyncs the phone, so each
// check loads the state again and starts over when that happens (as sing-together-fixture.spec.ts does).
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';
import { quality, watchQuality } from '../../../parity/quality';

const NEXT = '[data-region="next-step"]';
const QUICK = { timeout: 3_000 };
const STEP = { first: 'blocked', 'first-soft': 'soft', 'first-ready': 'ready' } as const;
type State = keyof typeof STEP;

/** `state` on `/room`, held until `check` passes on it. */
async function showing(room: FlowRoom, page: Page, state: State, check: () => Promise<void>): Promise<void> {
	await expect(async () => {
		await room.load('theo', state);
		await expect(page.locator(NEXT)).toHaveAttribute('data-step', STEP[state], QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

const textAt = (page: Page, big: boolean) =>
	page.evaluate((b) => {
		if (b) document.documentElement.dataset.text = '130';
		else delete document.documentElement.dataset.text;
	}, big);

test('H-03-AT-01: at p320 × 130 %, the primary is in view at the top; at first-ready, Start the party is', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize({ width: 320, height: 640 });
	await textAt(page, true);
	await showing(room, page, 'first', async () => {
		await page.evaluate(() => scrollTo(0, 0));
		await expect(page.locator(`${NEXT} button, ${NEXT} a[href]`).first()).toBeInViewport({ ratio: 1 });
	});
	await showing(room, page, 'first-ready', async () => {
		await page.evaluate(() => scrollTo(0, 0));
		await expect(page.getByRole('button', { name: 'Start the party' })).toBeInViewport({ ratio: 1 });
	});
});

test('H-03-AT-02: quality() for first, first-soft and first-ready at p320/p390/t768/w1280 × t100/t130', async ({
	room
}) => {
	test.setTimeout(300_000);
	const { guest } = await room.open('theo', { guest: '/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	await watchQuality(page);
	await page.reload();
	for (const state of Object.keys(STEP) as State[])
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const)
			for (const big of [false, true]) {
				await page.setViewportSize({ width, height });
				await textAt(page, big);
				const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
				await showing(room, page, state, async () => {
					expect(await quality(page, opts), `${state} at ${width}, ${big ? 130 : 100} %`).toEqual([]);
				});
			}
});

test('H-03-AT-07, second half: Back into Room settings focuses the page title', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	await showing(room, page, 'first', async () => {});
	await page.locator('a[href="/room/turns"]:visible').first().click();
	await expect(page).toHaveURL(/\/room\/turns/);
	await page.goBack();
	await expect(page).toHaveURL(/\/room(\?|$)/);
	await expect(page.locator('h1').first()).toBeFocused();
});

test('H-03-AT-11: with reduced motion, the arrival scroll to the first problem is done in the first frame', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	// Every scroll the page makes, timed: an instant scroll is one, a smooth one many across its ~300 ms.
	await page.addInitScript(() => {
		const w = window as unknown as { __scrolls: number[] };
		w.__scrolls = [];
		addEventListener('scroll', () => w.__scrolls.push(performance.now()));
	});
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 320, height: 568 });
	// A fresh arrival: the checks come in with the load, and the page goes to the first problem. The arrival happens
	// once per page load, so a try that a real-room frame spoiled reloads the page too.
	await expect(async () => {
		await page.reload();
		await room.load('theo', 'first');
		await expect(page.locator(NEXT)).toHaveAttribute('data-step', STEP.first, QUICK);
		await expect(page.locator('[data-region="checks"] [data-look="not-ready"] button').first()).toBeFocused(QUICK);
	}).toPass({ timeout: 90_000 });
	await page.waitForTimeout(500);
	const scrolls = await page.evaluate(() => (window as unknown as { __scrolls: number[] }).__scrolls);
	expect(scrolls.length, 'the page scrolled to the first problem').toBeGreaterThan(0);
	expect(scrolls.at(-1)! - scrolls[0]!, 'all in one frame').toBeLessThan(34);
});

// AT-04's frames, prototype beside app: H03_SHOTS=<dir> writes them; any other run skips this.
// shortcut: the parity project's app side skips every (client) pair until its harness joins a phone, so the pair
// (`#control/first`) is compared from these frames for now.
const PROTO = join(process.cwd(), 'tests/parity/design/prototypes/app/client/index.html');
const SIZES = [
	['p390-t100', 390, 844, false],
	['p320-t100', 320, 640, false],
	['p320-t130', 320, 640, true],
	['w1280', 1280, 800, false]
] as const;

test('frames: H-03/first, prototype and app, at p390, p320 × t100/t130 and w1280', async ({ room, browser }) => {
	const dir = process.env.H03_SHOTS;
	test.skip(!dir, 'H03_SHOTS not set');
	test.setTimeout(240_000);
	const proto = await (await browser.newContext()).newPage();
	const { guest } = await room.open('theo', { guest: '/room', host: '/search', tv: '/tv' });
	const page = guest.page;
	for (const [size, w, h, big] of SIZES) {
		await page.setViewportSize({ width: w, height: h });
		await proto.setViewportSize({ width: w, height: h });
		await textAt(page, big);
		await showing(room, page, 'first', async () => {
			await page.evaluate(() => scrollTo(0, 0));
			await page.waitForTimeout(400);
			await page.screenshot({ path: `${dir}/first-${size}-app.png` });
		});
		await proto.goto(`file://${PROTO}?at=theo#control/first`);
		await proto.evaluate((b) => (document.documentElement.style.fontSize = b ? '130%' : ''), big);
		await proto.waitForTimeout(500);
		// The prototype scrolls its own body (`.bd`) to the first problem on arrival, not the window (#2808).
		await proto.evaluate(() => document.querySelectorAll('.bd').forEach((el) => (el.scrollTop = 0)));
		await proto.screenshot({ path: `${dir}/first-${size}-proto.png` });
	}
});
