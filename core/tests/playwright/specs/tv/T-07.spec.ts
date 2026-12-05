// T-07 Tap for sound (#2117, screens/tv/T-07 §11): the layout at 960 × 540, the fit at both scales, focus on mount,
// the ring, the D-pad, Back left alone, no hover, the budgets and no "Encore". A blocked context is a mocked one that
// stays suspended while `__blocked` is set, so a press is refused or lets the sound run as the test says; the last test
// takes the real path, under world/autoplay.ts's policy. The throttled idle trace is tv-perf/T-07.perf.ts.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { tvBudget, tvQuality, TV_DPR, TV_SCALES, TV_VIEWPORT } from '../../world/tv';
import { autoplayIsBlocked, requireActivationForPlayback, revokeActivation } from '../../world/autoplay';
import { TV_SCREENS } from '../../world/tv-screens';
import { openTvRoom, type TvRoom } from '../../world/tv-room';
import { t } from '$lib/copy/en-tv';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const T07 = TV_SCREENS.find((s) => s.id === 'T-07')!;

/** The page's AudioContext stays suspended, and its resume does nothing, while `window.__blocked` is true. */
function mockBlocked() {
	const w = window as unknown as { __blocked: boolean; AudioContext: typeof AudioContext };
	w.__blocked = true;
	const Real = w.AudioContext;
	w.AudioContext = class extends Real {
		get state(): AudioContextState {
			return w.__blocked ? 'suspended' : super.state;
		}
		resume(): Promise<void> {
			return w.__blocked ? Promise.resolve() : super.resume();
		}
	};
}

/** `mockBlocked`, and every frame the page's sockets send kept in `window.__sent`. */
function mockBlockedAndRecord() {
	const w = window as unknown as { __blocked: boolean; __sent: string[]; AudioContext: typeof AudioContext };
	w.__blocked = true;
	w.__sent = [];
	const Real = w.AudioContext;
	w.AudioContext = class extends Real {
		get state(): AudioContextState {
			return w.__blocked ? 'suspended' : super.state;
		}
		resume(): Promise<void> {
			return w.__blocked ? Promise.resolve() : super.resume();
		}
	};
	const send = WebSocket.prototype.send;
	WebSocket.prototype.send = function (data) {
		w.__sent.push(String(data));
		return send.call(this, data);
	};
}

const open = (browser: Parameters<typeof openTvRoom>[0], baseURL: string, scale = 1, motion?: 'no-preference') =>
	openTvRoom(browser, baseURL, { at: 'doors', state: 'T-07', scale, init: mockBlocked, motion });
const shown = (tv: TvRoom) => expect(tv.root).toHaveAttribute('data-screen', 'T-07');
const button = (page: Page) => page.getByRole('button', { name: t.tv.t07.button });
const rect = (page: Page, sel: string) =>
	page.locator(sel).evaluate((el) => {
		const r = el.getBoundingClientRect();
		return { x: r.x, y: r.y, w: r.width, h: r.height };
	});
const px = (page: Page, sel: string) => page.locator(sel).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

test('T-07-AT-01, AT-03: the button 480 × 56, centred; hero 48, body 24; focused on mount with no key pressed', async ({
	world,
	browser
}, testInfo) => {
	const tv = await open(browser, world.baseURL);
	try {
		await shown(tv);
		await expect(button(tv.page)).toBeFocused({ timeout: 100 });
		const b = await rect(tv.page, '.action');
		expect(Math.abs(b.w - 480)).toBeLessThanOrEqual(1);
		expect(Math.abs(b.h - 56)).toBeLessThanOrEqual(1);
		expect(Math.abs(b.x + b.w / 2 - 480)).toBeLessThanOrEqual(1);
		expect(await px(tv.page, '.hero')).toBeCloseTo(48, 1);
		expect(await px(tv.page, '.body')).toBeCloseTo(24, 1);
		await tv.page.screenshot({ path: testInfo.outputPath('t07-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-07-AT-02 at ×${scale}: it fits, inside the safe frame`, async ({ world, browser }, testInfo) => {
		const tv = await open(browser, world.baseURL, scale);
		await watchQuality(tv.page);
		try {
			await shown(tv);
			expect(await tvQuality(tv.page)).toEqual([]);
			await tv.page.screenshot({ path: testInfo.outputPath(`t07-x${scale}.png`) });
		} finally {
			await tv.close();
		}
	});

test('T-07-AT-04: the ring is 3 px of rice, 3 px out, after the first key', async ({ world, browser }) => {
	const tv = await open(browser, world.baseURL);
	try {
		await shown(tv);
		await tv.page.keyboard.press('ArrowDown');
		const ring = await button(tv.page).evaluate((el) => {
			const s = getComputedStyle(el);
			return {
				focusVisible: el.matches(':focus-visible'),
				w: s.outlineWidth,
				offset: s.outlineOffset,
				c: s.outlineColor
			};
		});
		const rice = await tv.page.evaluate(() =>
			getComputedStyle(document.querySelector('[data-tv-root]')!).getPropertyValue('color')
		);
		expect(ring.focusVisible).toBe(true);
		// 0.1875rem: about 3 px at 960 × 540. Chrome floors an outline's width to whole px, so 2 or 3 (as focus.spec).
		expect(parseFloat(ring.w)).toBeGreaterThanOrEqual(2);
		expect(parseFloat(ring.w)).toBeLessThanOrEqual(3);
		expect(parseFloat(ring.offset)).toBeCloseTo(3, 0);
		expect(ring.c).toBe(rice);
	} finally {
		await tv.close();
	}
});

test('T-07-AT-05: arrows keep focus; a refused OK stays; an OK that runs leaves to the scene, focus on body', async ({
	world,
	browser
}) => {
	const tv = await open(browser, world.baseURL);
	try {
		await shown(tv);
		for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
			await tv.page.keyboard.press(key);
			await expect(button(tv.page), key).toBeFocused();
		}
		// Still suspended (a WebView that refuses): the screen stays and the button keeps focus for another press.
		await tv.page.keyboard.press('Enter');
		await tv.page.waitForTimeout(200);
		await shown(tv);
		await expect(button(tv.page)).toBeFocused();
		// Now the press lets the sound run: T-07 leaves at once and focus falls to body.
		await tv.page.evaluate(() => ((window as unknown as { __blocked: boolean }).__blocked = false));
		await tv.page.keyboard.press('Enter');
		await expect(tv.root).not.toHaveAttribute('data-screen', 'T-07');
		await expect.poll(() => tv.page.evaluate(() => document.activeElement === document.body)).toBe(true);
		// A second press once it runs is harmless.
		await tv.page.keyboard.press('Enter');
		await expect(tv.root).not.toHaveAttribute('data-screen', 'T-07');
	} finally {
		await tv.close();
	}
});

test('T-07 §1, §7: with no fixture, a context still suspended a second on shows T-07; the TV says so, and again on leaving', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', init: mockBlockedAndRecord });
	// D-47 `tv:audio`: the server mirrors it into the room TV's scene (tv-feed-d47.test.ts) and the sound check.
	const said = (blocked: boolean) =>
		tv.page.evaluate(
			(b) =>
				(window as unknown as { __sent: string[] }).__sent.some((f) => f.includes(`"type":"tv:audio","blocked":${b}`)),
			blocked
		);
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-07', { timeout: 5_000 });
		await expect.poll(() => said(true)).toBe(true);
		// A click anywhere is the press (§5).
		await tv.page.evaluate(() => ((window as unknown as { __blocked: boolean }).__blocked = false));
		await tv.page.mouse.click(40, 40);
		await expect(tv.root).not.toHaveAttribute('data-screen', 'T-07');
		await expect.poll(() => said(false)).toBe(true);
	} finally {
		await tv.close();
	}
});

test('T-07-AT-06, AT-07, AT-08, AT-10: Back left alone, no hover, the budgets, no "Encore"', async ({
	world,
	browser
}) => {
	const tv = await open(browser, world.baseURL, 1, 'no-preference');
	try {
		await shown(tv);
		const before = await tv.page.evaluate(() => history.length);
		for (const key of ['Escape', 'GoBack']) {
			const prevented = await tv.page.evaluate((k) => {
				const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
				document.activeElement!.dispatchEvent(e);
				return e.defaultPrevented;
			}, key);
			expect(prevented, key).toBe(false);
		}
		expect(await tv.page.evaluate(() => history.length)).toBe(before);
		expect(await button(tv.page).evaluate((el) => getComputedStyle(el).cursor)).toBe('auto');
		const hover = await tv.page.evaluate(() =>
			[...document.styleSheets]
				.flatMap((s) => {
					try {
						return [...s.cssRules].map((r) => r.cssText);
					} catch {
						return [];
					}
				})
				.filter((r) => r.includes('.action') && r.includes(':hover'))
		);
		expect(hover).toEqual([]);
		// The scene in has finished: nothing runs.
		await expect.poll(() => tv.page.evaluate(() => document.getAnimations().length), { timeout: 3_000 }).toBe(0);
		expect(await tvBudget(tv.page, T07.budget)).toEqual([]);
		expect(await tv.root.innerText()).not.toMatch(/encore/i);
	} finally {
		await tv.close();
	}
});

test('T-07 the real path: a context the policy keeps suspended shows T-07 by itself; a trusted OK leaves it', async ({
	world,
	browser
}) => {
	// No `?state=T-07` hold and no test-flipped flag: E2E.md's in-page policy refuses sound until a trusted event.
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: TV_DPR });
	try {
		const page = await ctx.newPage();
		await requireActivationForPlayback(page, { gateAudioContext: true, suspendAudioContext: true });
		await page.goto('/tv?ui=next&at=doors');
		const root = page.locator('[data-ui="enc-tv"]');
		expect(await autoplayIsBlocked(page)).toBe(true);
		await expect(root).toHaveAttribute('data-screen', 'T-07', { timeout: 5_000 });
		await page.keyboard.press('Enter');
		await expect(root).toHaveAttribute('data-screen', 'T-01');
	} finally {
		await ctx.close();
	}
});

test('T-07 #2779: hidden and shown again, a resume the policy refuses brings T-07 back by itself', async ({
	world,
	browser
}) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: TV_DPR });
	try {
		const page = await ctx.newPage();
		await requireActivationForPlayback(page, { gateAudioContext: true, suspendAudioContext: true });
		// `document.hidden` follows `__hidden`, so the page can be hidden and shown again (as lifecycle.spec.ts does).
		await page.addInitScript(() => {
			const w = window as unknown as { __hidden: boolean };
			w.__hidden = false;
			Object.defineProperty(document, 'hidden', { get: () => w.__hidden, configurable: true });
			Object.defineProperty(document, 'visibilityState', {
				get: () => (w.__hidden ? 'hidden' : 'visible'),
				configurable: true
			});
		});
		const show = (hidden: boolean) =>
			page.evaluate((h) => {
				(window as unknown as { __hidden: boolean }).__hidden = h;
				document.dispatchEvent(new Event('visibilitychange'));
			}, hidden);
		await page.goto('/tv?ui=next&at=doors');
		const root = page.locator('[data-ui="enc-tv"]');
		await expect(root).toHaveAttribute('data-screen', 'T-07', { timeout: 5_000 });
		// A trusted press: the context runs.
		await page.keyboard.press('Enter');
		await expect(root).toHaveAttribute('data-screen', 'T-01');
		await show(true);
		await revokeActivation(page);
		expect(await autoplayIsBlocked(page)).toBe(true);
		await show(false);
		await expect(root).toHaveAttribute('data-screen', 'T-07', { timeout: 5_000 });
	} finally {
		await ctx.close();
	}
});
