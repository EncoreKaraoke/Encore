// P22 — THE PHONE NEVER LIES ABOUT BEING JOINED (proposal 08). Three claims, each about what a phone RENDERS across a
// real reload or reconnect, which is why they need a browser:
//
//   1. A cold load of the line (`/line`, H-02) never says the line is empty over a line that has songs in it: the
//      socket's first snapshot is what fills it, and the empty state must wait for it.
//   2. None of it shifts the layout: CLS 0 for a guest who never joined (sent to G-02 by the server, AR-31) and for a
//      joined phone.
//   3. A phone whose session is gone is told so. Its socket reconnected as an anonymous spectator: the dot went
//      green, the page stayed, and every tap was refused with nothing saying why. A reconnect asks /api/me again now,
//      and so does the close the server sends when the session ends from another tab (proposal 20). A 401 is G-02's
//      join (ENC-JOIN-090).
//
// The old claim 1, a blip at page load (an unreachable /api/me read as "not joined"), was the old phone shell's
// client-side join check on `/queue`, with its grey rows and the dock's "Reconnecting…"; both went with the old dock.
// A (client) page is guarded by the server (AR-31), and its connection states are S-01's (conn-banner.spec.ts,
// offline-load.spec.ts).
//
// WHY WATCHERS AND NOT POLLS: every defect here is a FLASH or a state the phone moves through, and a poll can step
// over one. An init script's MutationObserver and layout-shift observer see every frame the page ever had.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { queueReady } from '../../world/actors';
import type { Page } from '@playwright/test';

/** The line's rows, and its empty state (H-02). */
const LINE_ROW = '[data-region="line"] [data-line-row]';
const LINE_EMPTY = '[data-region="line"] .empty';

/** Queue a song that is NOT ready, so the room has a row that stays put for the whole test. See p19. */
async function singUnprocessed(phone: Page, query: string): Promise<void> {
	await queueReady(phone, query);
}

/** Record, from the first byte of every load, whether the page EVER showed `selector`. */
async function watchFor(page: Page, selector: string): Promise<() => Promise<boolean>> {
	await page.addInitScript((sel) => {
		const w = window as unknown as { __saw?: boolean };
		w.__saw = false;
		const look = () => {
			if (document.querySelector(sel)) w.__saw = true;
		};
		new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true });
		document.addEventListener('DOMContentLoaded', look);
	}, selector);
	return () => page.evaluate(() => (window as unknown as { __saw?: boolean }).__saw === true);
}

/** Sum every layout shift from the first byte of every load, with what moved. */
async function watchCls(page: Page): Promise<() => Promise<{ cls: number; moved: string[] }>> {
	await page.addInitScript(() => {
		const w = window as unknown as { __cls: number; __moved: string[] };
		w.__cls = 0;
		w.__moved = [];
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as unknown as {
				value: number;
				hadRecentInput: boolean;
				startTime: number;
				sources?: { node?: Element; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[];
			}[]) {
				if (e.hadRecentInput) continue;
				w.__cls += e.value;
				for (const s of e.sources ?? []) {
					const [a, b] = [s.previousRect, s.currentRect];
					w.__moved.push(
						`${Math.round(e.startTime)}ms ${s.node?.nodeName}.${s.node?.className?.toString()} ` +
							`x ${Math.round(a.x)}→${Math.round(b.x)} y ${Math.round(a.y)}→${Math.round(b.y)} ` +
							`h ${Math.round(a.height)}→${Math.round(b.height)}`
					);
				}
			}
		}).observe({ type: 'layout-shift', buffered: true });
	});
	return () =>
		page.evaluate(() => {
			const w = window as unknown as { __cls: number; __moved: string[] };
			return { cls: w.__cls, moved: w.__moved };
		});
}

/* CLS 0 FROM THE FIRST BYTE, for the two loads a phone has: a guest who never joined, and a joined phone. */
for (const width of [390, 320]) {
	test(`no layout shift on a cold load at ${width}, joined or not`, async ({ browser, world }) => {
		const ctx = await browser.newContext({ viewport: { width, height: 844 }, baseURL: world.baseURL });
		const guest = await ctx.newPage();
		const guestCls = await watchCls(guest);
		const phone = await world.openPhone(`P22Cls${width}`);
		await phone.setViewportSize({ width, height: 844 });
		await singUnprocessed(phone, 'caroline');
		const phoneCls = await watchCls(phone);
		try {
			for (const path of ['/', '/line']) {
				await guest.goto(path);
				await expect(guest.locator(SEL.joinColumn).first()).toBeVisible({ timeout: 10_000 });
				await guest.waitForTimeout(1_000);
				const s = await guestCls();
				expect(s.cls, `never joined, ${path}: ${s.moved.join(', ')}`).toBe(0);
			}
			await phone.goto('/line');
			await expect(phone.locator(LINE_ROW).first()).toBeAttached({ timeout: 10_000 });
			await phone.waitForTimeout(1_500);
			const s = await phoneCls();
			expect(s.cls, `joined, /line: ${s.moved.join(', ')}`).toBe(0);
		} finally {
			await ctx.close();
		}
	});
}

test('a cold load of /line never says the line is empty over a line with songs in it', async ({ world }) => {
	const phone = await world.openPhone('P22Cold');
	await singUnprocessed(phone, 'caroline');

	// The socket's first snapshot held back, so the window before the line fills is wide enough to see on any box.
	await phone.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		const opened = Date.now();
		server.onMessage((m) => {
			const wait = opened + 1_500 - Date.now();
			if (wait > 0) setTimeout(() => ws.send(m), wait);
			else ws.send(m);
		});
		ws.onMessage((m) => server.send(m));
	});
	const sawEmpty = await watchFor(phone, LINE_EMPTY);
	await phone.goto('/line');
	await expect(phone.locator(LINE_ROW).first()).toBeAttached({ timeout: 10_000 });
	expect(await sawEmpty(), "the line's empty state showed before the first row").toBe(false);
});

test('a cold load of /line over a silent socket opens the drawer within about 2 s, saying nothing about the line', async ({
	world
}) => {
	const phone = await world.openPhone('P22Silent');
	await singUnprocessed(phone, 'caroline');

	// Open, but the server's frames never arrive: no snapshot, and no close that would say the socket gave up.
	await phone.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		ws.onMessage((m) => server.send(m));
	});
	const sawEmpty = await watchFor(phone, LINE_EMPTY);
	await phone.goto('/line');
	await expect(phone.locator('[data-region="line"]')).toBeVisible({ timeout: 4_000 });
	expect(await sawEmpty(), "the line's empty state showed with no snapshot in").toBe(false);
});

// From an old phone page, the phone goes to G-02's `/join` in this entry's place (ENC-JOIN-090). This machine and
// `/host` are the old pages left.
for (const start of ['/settings/server']) {
	test(`a phone whose session goes mid-party on ${start} goes to the join at once`, async ({ world }) => {
		const phone = await world.openPhone('P22Gone');
		await phone.goto(start);
		await expect(phone.locator(SEL.appShell).first()).toBeAttached();
		// Leave from another tab: the same cookie jar, so the server ends the session and clears the cookie. The
		// server then closes this page's socket too (proposal 20), and the phone asks /api/me at once. Before #996 the
		// socket came back as a spectator instead: green, the page up, every tap refused.
		expect((await phone.context().request.post('/api/room/leave')).status()).toBe(200);
		await expect(phone).toHaveURL(/\/join$/, { timeout: 15_000 });
		await expect(phone.locator(SEL.joinColumn).first()).toBeVisible();
	});
}
