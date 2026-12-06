// ONE PHONE, ONE SINGER, IN EVERY TAB (proposal 20). Two tabs of one phone browser share one session cookie, so
// they are one guest. Before this, a Leave in tab B left tab A saying "Maya" and still queuing songs the TV sang as
// "NOW SINGING Maya", a guest who had gone home; and after B joined as Theo, tab A kept saying Maya while its socket,
// on a reconnect, acted as Theo.
//
// Now: a Leave closes every socket of the leaver and ends the token on the server; the tab that joined or left says
// so on a BroadcastChannel; every other tab asks /api/me again, and a tab coming to the front asks too. A 401 is
// G-02's `/join` (ENC-JOIN-090); a different singer sends the tab home as them, from the join screen too.
//
// The last test is the security check: every op from a left session (a replayed cookie), a cookieless socket and a
// rejoined session, over HTTP and the socket.
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { DEMO_LIBRARY } from '../../world/seed';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { joinData } from '../../world/join';
import { en } from '$lib/copy/en';

/** A tab whose session went: G-02's `/join` in its place (ENC-JOIN-090), its dock gone. */
const toldOut = async (p: Page, timeout: number) => {
	await expect(p).toHaveURL(/\/join$/, { timeout });
	await expect(p.locator(SEL.joinColumn).first()).toBeVisible();
};
// Media for the PR, only when asked for: `P20_SHOTS=/dir`.
const SHOTS = process.env.P20_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = async (p: Page, name: string) => {
	if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` });
};

/** Who the tab is: Discover's You chip, named for them (G-05). */
const youChip = (p: Page, name: string) =>
	p.locator(`${SEL.discover} a.you`).and(p.getByRole('link', { name: en.discover.youChip(name) }));

/** Tab A joined as `name` on a phone of this width; tab B is a second tab of the SAME browser, so the same cookie. */
async function twoTabs(browser: Browser, world: World, name: string, width: number) {
	const context = await browser.newContext({
		viewport: { width, height: width === 320 ? 568 : 844 },
		baseURL: world.baseURL
	});
	const a = await context.newPage();
	await world.joinAs(a, name);
	const b = await context.newPage();
	await b.goto('/');
	await expect(youChip(b, name)).toBeVisible({ timeout: 15_000 });
	return { context, a, b };
}

/** G-29 You's Leave row (G-37's confirm), as a guest leaves (ENC-YOU-090 deleted the old You pane). */
const leaveRow = (tab: Page) =>
	tab.locator('[data-screen="G-29"] [data-region="group-leave"] [data-row="leave"] button');
async function leave(tab: Page): Promise<void> {
	await leaveRow(tab).click();
	await tab.locator('[data-region="confirm"]').getByRole('button', { name: en.confirm.leave.yes }).click();
	await tab.waitForURL((u) => u.pathname === '/join');
}
/** Leave through the real You, as a guest does. */
async function leaveFrom(tab: Page): Promise<void> {
	await tab.goto('/you');
	await expect(leaveRow(tab)).toBeEnabled({ timeout: 15_000 });
	await leave(tab);
}

/** The tab that tapped Leave: G-02's join, and it stays there. Read twice, the second time well past the server's
 *  close and a re-check, so a late move cannot slip in after the first look. */
async function leaverSeesPlainJoin(tab: Page): Promise<void> {
	await expect(tab.locator(SEL.joinColumn).first()).toBeVisible();
	for (const wait of [0, 2_000]) {
		await tab.waitForTimeout(wait);
		expect(new URL(tab.url()).pathname).toBe('/join');
		expect(await tab.locator(SEL.discover).count(), 'home outlived the leave').toBe(0);
	}
}

test('the only tab that taps Leave lands on the plain join screen', async ({ browser, world }) => {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: world.baseURL });
	const a = await context.newPage();
	await world.joinAs(a, 'Maya');
	await leaveFrom(a);
	await leaverSeesPlainJoin(a);
	await shot(a, 'phone-leaver-one-tab-390');
	await context.close();
});

test('with two tabs, the one that taps Leave lands on the plain join screen; the other is told', async ({
	browser,
	world
}) => {
	const { context, a, b } = await twoTabs(browser, world, 'Maya', 390);
	await leaveFrom(b);
	await leaverSeesPlainJoin(b);
	await toldOut(a, 3_000);
	await context.close();
});

// The old You pane's `beginLeave` order (the server's close before the Leave's answer) went with it (ENC-YOU-090);
// G-37's own probes hold You's Leave.
test('the leaver whose /api/me never answers still lands on the join screen (left)', async ({ browser, world }) => {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: world.baseURL });
	const a = await context.newPage();
	await world.joinAs(a, 'Maya');
	await a.goto('/you');
	await expect(leaveRow(a)).toBeEnabled({ timeout: 15_000 });
	// From here /api/me hangs, so the server's close can't settle this tab: only You's own call can.
	await a.route('**/api/me', () => {});
	await leave(a);
	await leaverSeesPlainJoin(a);
	await context.close();
});

/** What the new TV says now, whitespace folded, after the screen it is on: `T-03: …` (the intro's sign names the
 *  singer, where the old TV's "Now singing" card did) or `T-04: …` (the stage). */
const tvText = async (tv: Page) => {
	const screen =
		(await tv
			.locator(SEL.tvScene)
			.getAttribute('data-screen')
			.catch(() => null)) ?? '?';
	return `${screen}: ${(await tv.locator(SEL.tvFrame).innerText()).replace(/\s+/g, ' ')}`;
};
/** A song of Theo's up: the intro or the stage, naming him. */
const THEO_UP = /^T-0[34]:.*theo/i;

// The tests that read the TV read the new one (previewed); the phone-only tests are left as they were.
test.describe('with the TV', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });
	for (const width of [390, 320]) {
		test(`${width}: a Leave in one tab puts the other on the join screen; a join there makes it that singer`, async ({
			browser,
			world
		}) => {
			test.setTimeout(180_000);
			const worker = await startFakeWorker(world);
			try {
				const tv = await world.openTv();
				const { context, a, b } = await twoTabs(browser, world, 'Maya', width);
				await readySong(world, a, 'caroline');

				await leaveFrom(b);
				// At once: the server closed A's socket and B told A on the channel.
				await toldOut(a, 3_000);
				expect(await a.locator(SEL.discover).count(), 'tab A kept the home of a guest who left').toBe(0);
				await shot(a, `phone-tab-left-${width}`);

				// B joins as Theo, and A, on the join screen, goes home as Theo too.
				await world.joinAs(b, 'Theo');
				await a.bringToFront();
				await expect(youChip(a, 'Theo')).toBeVisible({ timeout: 5_000 });
				await shot(a, `phone-tab-adopted-${width}`);

				// A's + now queues a turn the TV names as Theo, never as the guest who left.
				await queueReady(a, 'caroline');
				await expect.poll(() => tvText(tv), { timeout: 20_000 }).toMatch(THEO_UP);
				expect(await tvText(tv)).not.toMatch(/maya/i);
				if (width === 390) await shot(tv, 'tv-theo-sings');
				await context.close();
			} finally {
				await worker.stop();
			}
		});
	}
});

test('a tab that heard nothing catches up on a reconnect and when it comes to the front', async ({
	browser,
	world
}) => {
	// No tab says anything here: the leave and the join go over the browser's own request API, as a tab whose
	// message a frozen browser never delivered would see it.
	const { context, a, b } = await twoTabs(browser, world, 'Maya', 390);
	await b.close();
	expect((await context.request.post('/api/room/leave')).status()).toBe(200);
	// The server closed A's socket, so A reconnected, asked, and was told no.
	await toldOut(a, 4_000);

	const join = await context.request.post('/api/join', { data: joinData(world.code, 'Theo') });
	expect(join.status()).toBe(200);
	await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(youChip(a, 'Theo')).toBeVisible({ timeout: 5_000 });
	await context.close();
});

test('a tab frozen in the background while the other one left comes back to the join screen, not an error', async ({
	browser,
	world
}) => {
	const { context, a, b } = await twoTabs(browser, world, 'Maya', 390);
	// Anything "Reconnecting…" or an error toast ever painted in tab A, from here on.
	await a.evaluate(() => {
		const w = window as unknown as { __seen: string[] };
		w.__seen = [];
		new MutationObserver(() => {
			const t = document.body.innerText;
			for (const s of ['Reconnecting', "Couldn't", 'error'])
				if (t.includes(s) && !w.__seen.includes(s)) w.__seen.push(s);
		}).observe(document, { childList: true, subtree: true, characterData: true });
	});
	const cdp = await context.newCDPSession(a);
	await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
	await leaveFrom(b);
	await b.waitForTimeout(2_000);
	await cdp.send('Page.setWebLifecycleState', { state: 'active' });
	await toldOut(a, 4_000);
	expect(await a.locator(SEL.discover).count()).toBe(0);
	expect(await a.evaluate(() => (window as unknown as { __seen: string[] }).__seen)).toEqual([]);
	await shot(a, 'phone-tab-thawed-390');
	await context.close();
});

/** Open a raw socket from a page of `ctx` (so it carries that context's cookie), send `frames`, and report what came back. */
async function rawSocket(ctx: BrowserContext, frames: unknown[]) {
	const page = await ctx.newPage();
	await page.goto('/health');
	const seen = await page.evaluate(async (frames) => {
		const ws = new WebSocket(`ws://${location.host}/ws?role=phone`);
		// The old arm's own answers (`op:reject`, no `t`), and each `playback` delta, as whether it paused the stage.
		const got: { type: string; reason?: string; paused?: boolean }[] = [];
		ws.onmessage = (e) => {
			const f = JSON.parse(String(e.data));
			if (!f.t) got.push(f);
			else if (f.t === 'delta')
				for (const d of f.d)
					if (d.type === 'playback') got.push({ type: 'playback', paused: d.now?.state === 'paused' });
		};
		await new Promise((r) => (ws.onopen = r));
		// A socket hears the room only after its hello is answered (D-01).
		ws.send(JSON.stringify({ t: 'hello' }));
		for (const f of frames) ws.send(JSON.stringify(f));
		await new Promise((r) => setTimeout(r, 1_500));
		ws.close();
		return got;
	}, frames);
	await page.close();
	return seen;
}

const add = (singerId: string, mediaId: string) => ({
	type: 'queue:command',
	command: {
		clientOpId: `op-${Math.random().toString(36).slice(2)}`,
		op: {
			op: 'line.add',
			entry: {
				id: `e-${Math.random().toString(36).slice(2)}`,
				mediaId,
				singerId,
				status: 'queued',
				rotationSeq: -1,
				addedAt: Date.now()
			}
		}
	}
});
const OTHER_OPS = [
	// D-05: refused as not_joined too.
	{ t: 'cmd', opId: 'left-pause', op: { op: 'play.pause' } },
	// D-06: refused as not_joined before the turn is even looked at.
	{ t: 'cmd', opId: 'left-cheer', op: { op: 'react', turnId: 'any', kind: 'clap' } }
];

test.describe('security', () => {
	// A 40 s song, so Theo is still singing while the left session tries to pause him.
	test.use({
		coreEnv: { ENCORE_PREVIEW_UI: '1' },
		demoLibrary: [[...DEMO_LIBRARY, { file: 'long.wav', seconds: 40, hz: [220] }], { scope: 'test' }]
	});

	test('a left session, a cookieless socket and a rejoined one can do nothing as the guest who left', async ({
		browser,
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world);
		try {
			const tv = await world.openTv();
			const { context, a, b } = await twoTabs(browser, world, 'Maya', 390);
			await readySong(world, a, 'long');
			const mediaId = (await world.awaitDemoTrack('long')).id;
			const maya = (await (await context.request.get('/api/me')).json()).singer.id as string;
			const token = (await context.cookies()).find((c) => c.name === 'encore_singer')!;

			// A socket held open in tab B: the Leave must close it.
			const held = b.evaluate(
				() =>
					new Promise<number>((resolve) => {
						const ws = new WebSocket(`ws://${location.host}/ws?role=phone`);
						ws.onclose = (e) => resolve(e.code);
					})
			);
			await b.waitForTimeout(500);
			expect((await context.request.post('/api/room/leave')).status()).toBe(200);
			expect(await held, "the leaver's other socket stayed open").toBe(4001);

			// The same browser, rejoined as Theo: it is Theo, it cannot queue as Maya, and its own turn plays.
			await world.joinAs(a, 'Theo');
			const theo = (await (await context.request.get('/api/me')).json()).singer.id as string;
			const fromTheo = await rawSocket(context, [add(maya, mediaId), add(theo, mediaId)]);
			const rejects = fromTheo.filter((e) => e.type === 'op:reject').map((e) => e.reason);
			expect(rejects).toEqual(['singerId does not match this session']);
			await expect.poll(() => tvText(tv), { timeout: 20_000 }).toMatch(THEO_UP);

			// A replayed copy of the cookie that left: every HTTP op is a 401, every socket op acts as nobody.
			const replay = await browser.newContext({ baseURL: world.baseURL });
			await replay.addCookies([{ name: token.name, value: token.value, url: world.baseURL }]);
			expect((await replay.request.get('/api/me')).status()).toBe(401);
			expect((await replay.request.patch('/api/me', { data: { displayName: 'Maya' } })).status()).toBe(401);
			expect((await replay.request.get('/api/me/nights')).status()).toBe(401);
			// D-35: Leave is idempotent, so a cookie that already left is ApiOk<{}> and acts on nobody.
			const again = await replay.request.post('/api/room/leave');
			expect([again.status(), await again.json()]).toEqual([200, { ok: true, data: {} }]);
			expect((await replay.request.post('/api/process', { data: { mediaId } })).status()).toBe(401);
			// And a socket with no cookie at all.
			const bare = await browser.newContext({ baseURL: world.baseURL });
			for (const ctx of [replay, bare]) {
				const seen = await rawSocket(ctx, [add(maya, mediaId), ...OTHER_OPS]);
				expect(seen.find((e) => e.type === 'op:reject')?.reason).toBe('join the room first');
				// The pause did nothing: no broadcast stopped Theo's song.
				expect(seen.some((e) => e.type === 'playback' && e.paused)).toBe(false);
			}

			// None of it reached the room: Theo still sings, and the TV never names the guest who left.
			await tv.waitForTimeout(1_000);
			const stage = await tvText(tv);
			// The intro or the stage still names Theo.
			expect(stage).toMatch(THEO_UP);
			expect(stage).not.toMatch(/maya/i);
			for (const c of [replay, bare, context]) await c.close();
		} finally {
			await worker.stop();
		}
	});
});
