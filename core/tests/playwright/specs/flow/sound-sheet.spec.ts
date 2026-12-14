// G-26 Key and guide on an ENCORE_FIXTURES=1 build: `?at=theo&state=singing` puts Sam's song on stage, and
// Sam's phone on `/turn` shows Singing, whose Key and guide opens the sheet. Done in view at 320 × 130 %, focus on the
// title and back to its opener, Back closing it, Key + sending `play.key`, offline, the song ending under it (and Back
// and Forward after that), and reduced motion.
// The fixture's turn isn't the hub's, so the hub answers
// `play.key` with `stale`: the "+1" at once, its rollback and the 2 s toast on an ack are `turn-sound.test.ts`'s.
// shortcut: AT-02's quality matrix and AT-04's parity need the wide dialog sizes and the prototype pair.
import type { Page } from '@playwright/test';
import { expectOfflineTap } from '../../world/toast';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const SINGING = '[data-turn-screen="singing"]';
const SHEET = '[data-region="sound-sheet"]';

/** Every `cmd` op the page sends from now on, as JSON. */
async function watchOps(page: Page): Promise<() => Promise<{ op: string; keyShift?: number }[]>> {
	await page.evaluate(() => {
		const w = window as unknown as { __ops: unknown[]; __sendHooked?: boolean };
		w.__ops = [];
		if (w.__sendHooked) return;
		w.__sendHooked = true;
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.startsWith('{')) {
				const f = JSON.parse(data) as { t?: string; op?: unknown };
				if (f.t === 'cmd' && f.op) w.__ops.push(f.op);
			}
			return send.call(this, data);
		};
	});
	return () => page.evaluate(() => (window as unknown as { __ops: { op: string; keyShift?: number }[] }).__ops);
}

async function samOnTurn(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	return guest.page;
}

/** Loads `singing`, opens the sheet from Key and guide, and runs `check`. */
async function withSheet(room: FlowRoom, page: Page, check: () => Promise<void>, state = 'singing'): Promise<void> {
	// An earlier block may have left the sheet up.
	if (await page.locator(SHEET).isVisible()) await page.keyboard.press('Escape');
	await room.load('theo', state);
	await expect(page.locator(SINGING)).toBeVisible();
	await page.locator(SINGING).getByRole('button', { name: 'Key and guide' }).click();
	await expect(page.locator(SHEET)).toBeVisible();
	await check();
}

test('G-26-AT-01, AT-06: at 320 × 130 % Done is in view; focus opens on "Key and guide"; Escape closes back on Key and guide', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const opener = page.locator(SINGING).getByRole('button', { name: 'Key and guide' });
	await withSheet(room, page, async () => {
		const sheet = page.getByRole('dialog', { name: 'Key and guide' });
		await expect(sheet.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
		await expect(sheet.getByRole('heading', { name: 'Key and guide' })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(opener).toBeFocused();
	});
});

test('G-26-AT-06: Tab and Shift+Tab cycle inside the sheet, never out to the page under it', async ({ room }) => {
	const page = await samOnTurn(room);
	await withSheet(room, page, async () => {
		const inSheet = () => page.evaluate((sel) => !!document.activeElement?.closest(sel), 'dialog, [role="dialog"]');
		const focusables = await page
			.getByRole('dialog', { name: 'Key and guide' })
			.locator('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
			.count();
		expect(focusables).toBeGreaterThan(1);
		// Round the sheet once and a little more: each stop stays inside it.
		for (let i = 0; i < focusables + 2; i++) {
			await page.keyboard.press('Tab');
			expect(await inSheet(), `Tab ${i + 1} left the sheet`).toBe(true);
		}
		for (let i = 0; i < focusables + 2; i++) {
			await page.keyboard.press('Shift+Tab');
			expect(await inSheet(), `Shift+Tab ${i + 1} left the sheet`).toBe(true);
		}
	});
});

test('G-26-AT-03, AT-05: Key + sends play.key {keyShift: 1}; Back closes the sheet on /turn', async ({ room }) => {
	const page = await samOnTurn(room);
	const ops = await watchOps(page);
	await withSheet(room, page, async () => {
		const sheet = page.locator(SHEET);
		await sheet.getByRole('button', { name: 'Key up' }).click();
		await expect.poll(async () => (await ops()).find((o) => o.op === 'play.key')?.keyShift).toBe(1);
		await page.goBack();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/\/turn(\?|$)/);
		await expect(page.locator(SINGING)).toBeVisible();
	});
});

test('G-26-AT-08, AT-09, #5130: offline the controls wait (a tap toasts, no reason line) and Done closes; the song ending under it closes it for good', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await withSheet(room, page, async () => {
		await page.context().setOffline(true);
		const sheet = page.locator(SHEET);
		try {
			const up = sheet.getByRole('button', { name: 'Key up' });
			await expect(up).toHaveAttribute('aria-disabled', 'true', { timeout: 6_000 });
			await expectOfflineTap(page, up);
			await expect(sheet.getByText("Changes wait until you're back.")).toHaveCount(0);
			await sheet.getByRole('button', { name: 'Done' }).click();
			await expect(sheet).toHaveCount(0);
		} finally {
			await page.context().setOffline(false);
		}
	});
	// AT-09: open again, then the song leaves the stage.
	await withSheet(room, page, async () => {
		await room.load('theo', 'after-song');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page.locator(SINGING)).toHaveCount(0);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});
});

test('G-26-AT-03: after the song ends under the sheet, its entry is empty, and Back then Forward never reopen it', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await withSheet(room, page, async () => {
		await room.load('theo', 'after-song');
		await expect(page.locator(SHEET)).toHaveCount(0);
		// `dropSheet` emptied the shallow entry the sheet had pushed.
		expect(await page.evaluate(() => (history.state as Record<string, unknown>)?.['sveltekit:states'] ?? {})).toEqual(
			{}
		);
		await page.goBack();
		await page.goForward();
		await expect(page).toHaveURL(/\/turn(\?|$)/);
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});
});

test('G-26-AT-07: under reduced motion the sheet appears at once, with nothing animating in it', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await withSheet(room, page, async () => {
		const motion = await page.locator(SHEET).evaluate((sheet) => {
			const els = [sheet, ...sheet.querySelectorAll('*')];
			const ms = (v: string) => Math.max(...v.split(',').map((x) => parseFloat(x) || 0));
			return {
				timed: els.filter((el) => {
					const s = getComputedStyle(el);
					return ms(s.transitionDuration) > 0 || ms(s.animationDuration) > 0;
				}).length,
				running: sheet.getAnimations({ subtree: true }).length
			};
		});
		expect(motion).toEqual({ timed: 0, running: 0 });
		await page.keyboard.press('Escape');
	});
});

test('#5645: on a TV that cannot change the key, with a box that makes it, Key stays on and says the key is being made, or that it could not be', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const sheet = page.locator(SHEET);
	const value = sheet.getByRole('group', { name: 'Key' }).locator('b');
	const tag = sheet.locator('[data-region="sound-key-made"]');
	await withSheet(
		room,
		page,
		async () => {
			await expect(sheet.getByRole('button', { name: 'Key up' })).toBeEnabled();
			await expect(value).toHaveText('+2');
			await expect(tag).toHaveText('+2 · making');
			// Two quick taps send one key, once they settle: no key sent, or swapped to, on the way.
			const ops = await watchOps(page);
			await sheet.getByRole('button', { name: 'Key up' }).click();
			await sheet.getByRole('button', { name: 'Key up' }).click();
			await expect(value).toHaveText('+4');
			await expect
				.poll(async () => (await ops()).filter((o) => o.op === 'play.key').map((o) => o.keyShift))
				.toEqual([4]);
		},
		'singing,key-two,key-made'
	);
	await withSheet(
		room,
		page,
		async () => {
			// The made key failed, so the room still hears the song's own key: the stepper says so.
			await expect(value).toHaveText('0');
			await expect(tag).toHaveText("Can't make +2");
		},
		'singing,key-two,key-made,key-unmade'
	);
});

// The PR's frames: G26_SHOTS=<dir> writes them; any other run skips this.
test('frames: the sheet at 390, at 320 × 130 % and as the wide dialog', async ({ room }) => {
	const dir = process.env.G26_SHOTS;
	test.skip(!dir, 'G26_SHOTS not set');
	const page = await samOnTurn(room);
	for (const [w, h, text] of [
		[390, 844, '100'],
		[320, 640, '130'],
		[1280, 800, '100']
	] as const) {
		await page.setViewportSize({ width: w, height: h });
		await page.evaluate((t) => (document.documentElement.dataset.text = t), text);
		await withSheet(room, page, async () => {
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${dir}/sound-${w}-t${text}.png` });
			await page.keyboard.press('Escape');
		});
	}
	// #5645: Key mid-song on a TV that plays made keys, at 320 × 130 %.
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	for (const [name, state] of [
		['making', 'singing,key-two,key-made'],
		['unmade', 'singing,key-two,key-made,key-unmade']
	] as const)
		await withSheet(
			room,
			page,
			async () => {
				await page.waitForTimeout(500);
				await page.screenshot({ path: `${dir}/sound-made-${name}-320-t130.png` });
			},
			state
		);
});
