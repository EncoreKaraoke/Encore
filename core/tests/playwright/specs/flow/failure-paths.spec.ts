// Failure paths (ENC-QA-023, QA-14, #2157): a song that fails, across phone, TV and admin, and the room's own
// failures (full, a changed code, no worker, low storage), each on a real room and each showing its screen. The
// failure is the box's own where it can be made one: the TV's request for the song answers 404, the fake worker fails
// its split, the code is changed on A-14's endpoint, the cap and the storage limit come from the core's env.
import type { Browser, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';
import { t as adminEn } from '$lib/copy/en-admin';

const FIX = { ENCORE_FIXTURES: '1' };
const FAILED = '[data-turn-screen="failed"]';
const needs = adminEn.admin.home.needs;
const na = adminEn.admin.network;

/** The Server admin's Admin home (A-06), signed in, and its Needs you section. */
async function adminHome(
	world: World,
	browser: Browser
): Promise<{ page: Page; needsYou: ReturnType<Page['locator']> }> {
	const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await world.becomeHost(page);
	await page.goto('/admin');
	await expectScreen(page, 'A-06');
	return { page, needsYou: page.locator('section[aria-labelledby="a06-needs"]') };
}

test.describe('A song fails', () => {
	test.use({ coreEnv: FIX });

	test('G-25 → Pick another song → it plays in the same turn; the TV says whose song failed (T-06)', async ({
		world
	}) => {
		test.setTimeout(180_000);
		await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		const tv = await world.openTv();
		const dead = await world.awaitDemoTrack('dont-stop');
		// Discover's Ready tonight shelf shows from 3 ready songs: it is where Pick another song picks from.
		for (const song of ['dont-stop', 'sweet-caroline', 'bohemian', 'livin']) await readySong(world, sam, song);
		await tv.route(`**/*${dead.id}*`, (route) => route.fulfill({ status: 404, body: '' }));
		await queueReady(sam, 'dont-stop');
		// The TV can't load it: the band names whose song it was, and Sam's phone shows Song didn't play.
		await expect(tv.locator(SEL.tvBandFailed)).toContainText("Sam's song couldn't play", { timeout: 30_000 });
		// From here, every `cmd` op Sam's phone sends, and the turns its socket is sent.
		const turns: { id: string; songId: string }[][] = [];
		sam.on('websocket', (ws) =>
			ws.on('framereceived', ({ payload }) => {
				if (typeof payload !== 'string' || !payload.includes('"t":"snapshot"')) return;
				const f = JSON.parse(payload) as { room?: { turns?: { id: string; songId: string }[] } };
				if (f.room?.turns) turns.push(f.room.turns);
			})
		);
		await sam.addInitScript(() => {
			const w = window as unknown as { __ops: unknown[] };
			w.__ops = [];
			const send = WebSocket.prototype.send;
			WebSocket.prototype.send = function (data) {
				if (typeof data === 'string' && data.startsWith('{')) {
					const f = JSON.parse(data) as { t?: string; op?: unknown };
					if (f.t === 'cmd' && f.op) w.__ops.push(f.op);
				}
				return send.call(this, data);
			};
		});
		await sam.goto('/turn');
		await expectScreen(sam, 'G-25');
		await expect(sam.locator(FAILED)).toBeVisible();
		const turnId = turns.flat().find((x) => x.songId === dead.id)?.id;
		expect(turnId, "Sam's failed turn is in the room").toBeTruthy();
		// Pick another song: Discover in swap mode, and the pick swaps into that same turn.
		await sam.locator(FAILED).getByRole('button', { name: 'Pick another song' }).click();
		await expect(sam.locator('[data-region="swap-plate"]')).toContainText('Pick a ready song instead');
		const card = sam.locator(SEL.songCard, { hasText: /sweet-caroline/i }).first();
		await card.locator('> button[data-kind]').first().click();
		await sam.waitForURL((u) => u.pathname === '/turn', { timeout: 15_000 });
		const caroline = await world.awaitDemoTrack('sweet-caroline');
		const ops = await sam.evaluate(() => (window as unknown as { __ops: unknown[] }).__ops);
		expect(ops).toContainEqual({ op: 'line.swap', turnId, songId: caroline.id });
		// It plays: the TV's intro names Sam, then the stage has Sam's new song.
		await expect(tv.locator(`${SEL.tvIntro}, ${SEL.tvStage}`)).toContainText('Sam', { timeout: 30_000 });
		await expect(tv.locator(SEL.tvStage)).toContainText(/sweet-caroline/i, { timeout: 30_000 });
		// G-25-AT-03 (the #4980 ruling): the pick went back to the turn's own entry, so Back leaves `/turn`; there is
		// no second `/turn` where Discover was.
		await sam.goBack();
		await expect.poll(() => new URL(sam.url()).pathname).not.toBe('/turn');
	});

	test('A song can’t be made: the phone says Can’t make tonight, and Admin home’s Needs you names it (A-06)', async ({
		world,
		browser
	}) => {
		test.setTimeout(120_000);
		await startFakeWorker(world, { fail: 'stems' });
		const kai = await world.openPhone('Kai');
		await queueReady(kai, 'livin-on-a-prayer');
		await kai.goto('/search?q=livin');
		// Search files it under Can't make tonight.
		await expect(async () => {
			await kai.reload();
			await expect(kai.getByRole('heading', { name: /^Can't make tonight/ })).toBeVisible({ timeout: 3_000 });
		}).toPass({ timeout: 60_000 });
		await expect(kai.locator(SEL.songCard, { hasText: /livin/i }).first()).toBeVisible();
		// The box's own Needs you names the song, the step that failed and who it was for (#3325).
		const song = (await world.awaitDemoTrack('livin')).title;
		const { needsYou } = await adminHome(world, browser);
		const row = needsYou.locator('li.row', { hasText: needs.failed.title(song) }).first();
		await expect(row).toBeVisible({ timeout: 30_000 });
		await expect(row).toContainText(adminEn.admin.home.making.job.stems);
		await expect(row).toContainText('Kai');
		await expect(row).toContainText(needs.failed.fix);
	});
});

test.describe('The room is full', () => {
	test.use({ coreEnv: { ...FIX, ENCORE_MAX_PHONES: '1' } });

	test('A new phone at the code: This party is full, in place (S-11)', async ({ world, browser }) => {
		await world.openPhone('Alex');
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`/join/${world.code}`);
		await expectScreen(page, 'S-11');
		await expect(page.getByRole('heading', { name: 'This party is full' })).toBeVisible();
	});
});

test.describe('The room’s own failures', () => {
	test.use({ coreEnv: FIX });

	test('The code changed: the old code says so (G-01) and opens the code boxes (G-02); the TV shows the new one', async ({
		world,
		browser
	}) => {
		const tv = await world.openTv();
		const old = world.code;
		const { page: admin } = await adminHome(world, browser);
		// Network and joining (A-14): Make a new one, which asks first.
		await admin.goto('/admin/network');
		await expectScreen(admin, 'A-14');
		const made = admin.waitForResponse((r) => /\/api\/admin\/rooms\/[^/]+\/code$/.test(new URL(r.url()).pathname));
		await admin.getByRole('button', { name: na.newCode.row }).click();
		await admin.getByRole('alertdialog').getByRole('button', { name: na.newCode.yes }).click();
		const { code } = ((await (await made).json()) as { data: { code: string } }).data;
		expect(code).toMatch(/^[A-Z0-9]{6}$/);
		expect(code).not.toBe(old);
		// The old code's link: That code has changed (G-01), and Type a room code opens the boxes, empty (G-02).
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await page.goto(`/join/${old}`);
		await expectScreen(page, 'G-01');
		await expect(page.getByRole('heading', { name: en.join.code.expiredTitle })).toBeVisible();
		await page.getByRole('button', { name: 'Type a room code' }).click();
		await expectScreen(page, 'G-02');
		// The TV shows the new code, set as it prints it ("ZYEF 38").
		const shown = new RegExp(`${code.slice(0, 4)}\\s*${code.slice(4)}`);
		await expect(tv.locator('[data-tv-root]')).toContainText(shown, { timeout: 15_000 });
		// Typed in the boxes, the new code finds the party and joins; the phone, now in the room, is told the code
		// (ENC-NGW-009: a phone outside the room is not).
		await page.keyboard.type(code);
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(new RegExp(`/join/${code}$`));
		await page.locator(SEL.nameInput).fill('Rae');
		await page.getByRole('button', { name: SEL.submit }).click();
		await page.waitForURL((u) => u.pathname === '/');
		await page.goto('/you/help');
		await expect(page.locator('[data-row="room-code"]')).toContainText(shown);
	});

	test('No worker: an Add is held, Can’t make songs lists it (S-10), and Admin home says a worker went offline', async ({
		world,
		browser
	}) => {
		const worker = await startFakeWorker(world);
		const { needsYou } = await adminHome(world, browser);
		await worker.stop();
		await expect(needsYou).toContainText(/is offline|No worker connected/, { timeout: 60_000 });
		const sam = await world.openPhone('Sam');
		await sam.goto('/search?q=caroline');
		// A phone's flat row (ENC-NGSR-002): its Add shows under the keyboard.
		await sam.getByRole('button', { name: /^Add sweet-caroline/ }).press('Enter', { timeout: 15_000 });
		await sam.goto('/?state=cantmake');
		await expectScreen(sam, 'S-10');
		await expect(sam.locator('[data-region="cantmake-held"] li', { hasText: 'sweet-caroline' })).toBeVisible({
			timeout: 15_000
		});
	});
});

test.describe('Storage is low', () => {
	test.use({ coreEnv: { ...FIX, ENCORE_MEDIA_MAX_GB: '0.000001' } });

	test('Admin home’s Needs you says so, Ready for tonight’s space row is Not ready (H-04), and the TV warns', async ({
		world,
		browser
	}) => {
		const tv = await world.openTv();
		const { needsYou } = await adminHome(world, browser);
		await expect(needsYou).toContainText(needs.storage.title, { timeout: 30_000 });
		const sam = await world.openPhone('Sam');
		// ENC-NGSET-003 took Ready for tonight off Room settings: the phone's own read of the checks says it.
		const space = async () => {
			const res = await sam.request.get('/api/room/checks');
			return ((await res.json()) as { data: { id: string; state: string }[] }).data.find((c) => c.id === 'space')
				?.state;
		};
		await expect.poll(space, { timeout: 30_000 }).toBe('not-ready');
		await expect(tv.locator('[data-tv-root]')).toContainText('The box is nearly full', { timeout: 30_000 });
	});

	test('#6174: the song sheet says so under Add for a song the box would make, and the line clears once storage frees', async ({
		world
	}) => {
		test.setTimeout(120_000);
		await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		// Sam's own socket, passed through. Once `freed`, the server's storage warning is left out of what reaches the app,
		// as when the box has room again; a reconnect brings the next snapshot.
		let freed = false;
		let toApp: { close: () => Promise<void> } | null = null;
		const strip = (m: string | Buffer): string | Buffer => {
			if (!freed || typeof m !== 'string') return m;
			const f = JSON.parse(m) as { t: string; room?: { room?: { boxWarnings?: { key: string }[] } }; d?: unknown[] };
			const keep = (ws: { key: string }[]) => ws.filter((w) => w.key !== 'storage');
			if (f.t === 'snapshot' && f.room?.room?.boxWarnings) f.room.room.boxWarnings = keep(f.room.room.boxWarnings);
			for (const d of f.t === 'delta' ? (f.d as { patch?: { boxWarnings?: { key: string }[] } }[]) : [])
				if (d.patch?.boxWarnings) d.patch.boxWarnings = keep(d.patch.boxWarnings);
			return JSON.stringify(f);
		};
		await sam.routeWebSocket(/\/ws/, (ws) => {
			const server = ws.connectToServer();
			toApp = { close: () => ws.close() };
			server.onMessage((m) => ws.send(strip(m)));
			// Its hello asks for a snapshot, not a catch-up, so the room is sent whole.
			ws.onMessage((m) => server.send(freed && typeof m === 'string' && m.includes('"t":"hello"') ? fresh(m) : m));
		});
		const fresh = (m: string): string => {
			const { epoch: _e, rev: _r, ...hello } = JSON.parse(m) as Record<string, unknown>;
			return JSON.stringify(hello);
		};
		await sam.goto('/search?q=caroline');
		await sam
			.locator('button.open', { hasText: /caroline/i })
			.first()
			.click({ timeout: 15_000 });
		// ENC-NGSR-003: on a phone, Search's row pushes the Song page, which carries the sheet's line.
		const sheet = sam.locator('[data-region="push-page"]');
		const line = sheet.locator('[data-box-line="storage"]');
		await expect(line).toHaveText(en.box.storage.phone, { timeout: 30_000 });
		// One line, under Add.
		const add = sheet.getByRole('button', { name: en.search.row.add, exact: true });
		await expect(line).toHaveCount(1);
		// Polled, as the sheet may still be rising.
		await expect
			.poll(async () => {
				const [a, l] = [await add.boundingBox(), await line.boundingBox()];
				return !!a && !!l && l.y >= a.y + a.height;
			})
			.toBe(true);
		freed = true;
		await toApp!.close();
		await expect(line).toHaveCount(0, { timeout: 30_000 });
		await expect(sheet).toBeVisible();
	});
});
