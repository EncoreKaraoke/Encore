// Flow 10 (EncoreUI-Assets flows/10-host-run.md, #2155): anyone fixes a moment, and taking, using and giving up host.
// One named test per diagram step. Most run on an ENCORE_FIXTURES=1 room (Sam's phone at 390 × 844, `theo`: Theo on
// stage, no host); an action sends its op or request to the real room, which has no such turn (D-32), so the test
// checks it went out, and taps last. Host away, the one step that is time on the server, runs on a real room.
// Not here: Undo after a skip and "Already skipped by Sam" (the real room's ack: probe/skip-undo and the H-05 probes);
// the line's drag and remove (flow 04, H-06); the TV notice naming who removed someone (C-11's own probe).
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom, type Surface } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { en } from '$lib/copy/en';
import { t as tvEn } from '$lib/copy/en-tv';
import { t as adminEn } from '$lib/copy/en-admin';

const ar = adminEn.admin.rooms;

const QUICK = { timeout: 3_000 };
type Op = { op: string; [k: string]: unknown };
const pb = en.room.playback;

/** Sam's phone at `path`, every `cmd` op it sends recorded (kept across reloads), and the TV. */
async function samAt(room: FlowRoom, path = '/'): Promise<{ page: Page; tv: Surface }> {
	const { guest, tv } = await room.open('theo', { guest: path, host: '/search', tv: '/tv' });
	await guest.page.addInitScript(() => {
		const w = window as unknown as { __ops: Op[] };
		w.__ops = [];
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.startsWith('{')) {
				const f = JSON.parse(data) as { t?: string; op?: Op };
				if (f.t === 'cmd' && f.op?.op) w.__ops.push(f.op);
			}
			return send.call(this, data);
		};
	});
	await guest.page.reload();
	return { page: guest.page, tv };
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __ops: Op[] }).__ops);
const op = (name: string, more: Record<string, unknown> = {}) => expect.objectContaining({ op: name, ...more });

async function at(
	room: FlowRoom,
	moment: Moment,
	state: string | undefined,
	check: () => Promise<void>,
	o?: Record<string, string>
) {
	await expect(async () => {
		await room.load(moment, state, o);
		await check();
	}).toPass({ timeout: 60_000 });
}

/** Every `/api/` request the page makes from now on. */
function asks(page: Page): { method: string; path: string }[] {
	const out: { method: string; path: string }[] = [];
	page.on('request', (r) => {
		const u = new URL(r.url());
		if (u.pathname.startsWith('/api/')) out.push({ method: r.method(), path: u.pathname });
	});
	return out;
}

/** The pill, then the song card's playback row (H-05). */
async function controls(page: Page): Promise<void> {
	const row = page.getByRole('group', { name: pb.label });
	if (!(await row.isVisible())) {
		await page.locator('[data-region="nowbar"] .open').click(QUICK);
		const more = page.getByRole('button', { name: en.drawer.cardMoreAria });
		if (await more.isVisible()) await more.click(QUICK);
	}
	await expectScreen(page, 'H-05');
}

test.describe('Flow 10 · anyone fixes a moment', () => {
	test('No host, not locked: the Now bar pill, then the drawer: Restart, Pause, Skip (H-05)', async ({ room }) => {
		const { page } = await samAt(room);
		await at(room, 'theo', undefined, async () => {
			await controls(page);
			for (const name of [pb.restart, pb.pause, pb.skip])
				await expect(
					page.getByRole('group', { name: pb.label }).getByRole('button', { name, exact: true })
				).toBeEnabled(QUICK);
		});
	});

	test('Pause: sends play.pause', async ({ room }) => {
		const { page } = await samAt(room);
		await at(room, 'theo', undefined, async () => {
			await controls(page);
			await page
				.getByRole('group', { name: pb.label })
				.getByRole('button', { name: pb.pause, exact: true })
				.click(QUICK);
			await expect.poll(() => sent(page), QUICK).toContainEqual(op('play.pause'));
		});
	});

	test('Paused: Resume on the phone, and the TV says Paused by Alex (T-06)', async ({ room }) => {
		const { page, tv } = await samAt(room);
		await at(room, 'theo', 'paused', async () => {
			await controls(page);
			await expect(
				page.getByRole('group', { name: pb.label }).getByRole('button', { name: pb.resume, exact: true })
			).toBeVisible(QUICK);
			await expectScreen(tv.page, 'T-04');
			// The band sets Alex as a singer chip, initial and name.
			await expect(tv.page.locator('[data-region="band"]')).toContainText(/Paused by\s.*Alex/, QUICK);
		});
	});

	test('Skip: sends play.skip', async ({ room }) => {
		const { page } = await samAt(room);
		await at(room, 'theo', undefined, async () => {
			await controls(page);
			await page
				.getByRole('group', { name: pb.label })
				.getByRole('button', { name: pb.skip, exact: true })
				.click(QUICK);
			await expect.poll(() => sent(page), QUICK).toContainEqual(op('play.skip'));
		});
	});

	test('Skipped: the TV’s notice band names who skipped (T-06)', async ({ room }) => {
		const { tv } = await samAt(room);
		await at(room, 'theo', 'T-06/skipped', async () => {
			await expectScreen(tv.page, 'T-02');
			await expect(tv.page.locator('[data-region="band"]')).toContainText(/skipped/, QUICK);
		});
	});

	test('Line empty now: the TV’s lobby (T-02) says the mic is free, phones Be first', async ({ room }) => {
		const { page, tv } = await samAt(room);
		await at(
			room,
			'theo',
			'T-02/empty',
			async () => {
				await expectScreen(tv.page, 'T-02');
				await expect(tv.page.getByText(tvEn.tv.t02.micFree)).toBeVisible(QUICK);
				await expect(tv.page.getByText(tvEn.tv.t02.micFreeSub)).toBeVisible(QUICK);
				await expect(page.locator('[data-region="nowbar"]')).toContainText(en.nowbar.beFirst, QUICK);
			},
			{ line: '0' }
		);
	});

	test('A person: People (C-10), then Person (C-11), Remove from the room', async ({ room }) => {
		const { page } = await samAt(room, '/room/people');
		const req = asks(page);
		await at(room, 'theo', undefined, async () => {
			await expectScreen(page, 'C-10');
			await expect(page.getByRole('link', { name: /Kai/ }).first()).toBeVisible(QUICK);
		});
		// The fixture's people answer a page load only with `?at=`, so the link's own page is opened with it.
		const href = await page.getByRole('link', { name: /Kai/ }).first().getAttribute('href');
		expect(href).toBe('/room/people/kai');
		await page.goto(`${href}?at=theo`);
		await at(room, 'theo', undefined, async () => {
			await expectScreen(page, 'C-11');
			const confirm = page.getByRole('alertdialog');
			if (!(await confirm.isVisible()))
				await page.getByRole('button', { name: new RegExp(`^${en.room.person.remove}`) }).click(QUICK);
			await expect(confirm).toContainText(en.room.person.confirmTitle('Kai'), QUICK);
			await confirm.getByRole('button', { name: en.room.person.confirmYes, exact: true }).click(QUICK);
			await expect
				.poll(() => req.some((r) => r.method === 'POST' && /\/people\/kai\/remove$/.test(r.path)), QUICK)
				.toBe(true);
		});
	});

	test('Make host: Become host? (C-25) is sent to that person', async ({ room }) => {
		const { page } = await samAt(room);
		await at(
			room,
			'theo',
			'become-host',
			async () => {
				await expectScreen(page, 'C-25');
				await expect(page.locator('[data-region="become-host"]')).toContainText('Alex', QUICK);
			},
			{ host: 'alex' }
		);
	});

	test('Locked by the host (C-24): Skip shows the lock, and opens Alex is the host, Ask Alex', async ({ room }) => {
		const { page } = await samAt(room);
		await at(room, 'theo', 'lock-all', async () => {
			await controls(page);
			await page.getByRole('button', { name: pb.lockedAria(pb.skip, 'Alex') }).click(QUICK);
			await expectScreen(page, 'C-24');
			const sheet = page.locator('[data-region="locked"]');
			await expect(sheet).toContainText(en.host.locked.title(pb.skip), QUICK);
			await expect(sheet).toContainText(en.host.locked.body('Alex'), QUICK);
			await expect(sheet).toContainText(en.host.ask('Alex'), QUICK);
		});
	});
});

test.describe('Flow 10 · taking, using and giving up host', () => {
	const hc = en.host.ctl;
	const toggle = (page: Page, name: string) =>
		page.locator('[data-region="host-locks"]').getByRole('switch', { name, exact: true });

	test('Someone else is host: Take host (C-22) says Alex is the host', async ({ room }) => {
		// The page opens C-22 on load from its `?state=`.
		const { page } = await samAt(room, '/room?state=take-host&host=alex');
		await at(
			room,
			'theo',
			'take-host',
			async () => {
				await expectScreen(page, 'C-22');
				await expect(page.locator('[data-region="take-host"]')).toContainText(en.host.take.otherTitle('Alex'), QUICK);
			},
			{ host: 'alex' }
		);
	});

	test('Host controls (C-23): nothing locked yet; lock Skip sends the lock', async ({ room }) => {
		const { page } = await samAt(room, '/room/host');
		const req = asks(page);
		await at(
			room,
			'theo',
			undefined,
			async () => {
				await expectScreen(page, 'C-23');
				await expect(page.locator('[data-region="host-status"]')).toContainText(hc.nothingLocked.trim(), QUICK);
				await toggle(page, en.host.control.skip.label).click(QUICK);
				await expect
					.poll(() => req.some((r) => r.method === 'PUT' && r.path === '/api/room/host/locks'), QUICK)
					.toBe(true);
			},
			{ host: 'me' }
		);
	});

	test('Lock everything: every room control locked, own songs stay open', async ({ room }) => {
		const { page } = await samAt(room, '/room/host');
		await at(
			room,
			'theo',
			'lock-all',
			async () => {
				await expectScreen(page, 'C-23');
				await expect(toggle(page, hc.allLabel)).toBeChecked(QUICK);
				await expect(page.locator('[data-region="host-locks"]')).toContainText(hc.byAll, QUICK);
			},
			{ host: 'me' }
		);
	});

	test('Hand over: pick a person, they get Become host? (C-25); waiting for them to accept', async ({ room }) => {
		const { page } = await samAt(room, '/room/host');
		await at(
			room,
			'theo',
			'handover-pending',
			async () => {
				await expectScreen(page, 'C-23');
				await expect(page.locator('[data-region="host-pending"]')).toContainText(hc.pending('Priya').lead, QUICK);
			},
			{ host: 'me' }
		);
	});

	test('They accept within 2 min: Become host? (C-25) with Accept', async ({ room }) => {
		const { page } = await samAt(room);
		const sheet = page.locator('[data-region="become-host"]');
		await at(
			room,
			'theo',
			'become-host',
			async () => {
				await expectScreen(page, 'C-25');
				await expect(sheet).toContainText(en.host.invite.question('Alex'), QUICK);
				await expect(sheet.getByRole('button', { name: en.host.invite.accept })).toBeVisible(QUICK);
			},
			{ host: 'alex' }
		);
	});

	test('No answer in 2 min: Become host? (C-25) says the invite expired', async ({ room }) => {
		const { page } = await samAt(room);
		const sheet = page.locator('[data-region="become-host"]');
		await at(
			room,
			'theo',
			'become-host-expired',
			async () => {
				await expectScreen(page, 'C-25');
				await expect(sheet).toContainText(en.host.invite.expiredTitle, QUICK);
			},
			{ host: 'alex' }
		);
	});

	test('Stop being host: it asks first, then room controls open to everyone', async ({ room }) => {
		const { page } = await samAt(room, '/room/host');
		const req = asks(page);
		await at(
			room,
			'theo',
			undefined,
			async () => {
				await expectScreen(page, 'C-23');
				await page.getByRole('button', { name: new RegExp(`^${hc.stopLabel}`) }).click(QUICK);
				await page.getByRole('alertdialog').getByRole('button', { name: en.confirm.stopHost.yes }).click(QUICK);
				await expect
					.poll(() => req.some((r) => r.method === 'DELETE' && r.path === '/api/room/host'), QUICK)
					.toBe(true);
			},
			{ host: 'me' }
		);
	});
});

// The real room: presence, the grace and the sweep are the server's clock, and a song must be on stage for Skip.
// A 40 s song, paused at once, holds the stage; the quiet limit is 2 s and the grace its 1 min floor.
test.describe('Flow 10 · on a real room', () => {
	test.use({
		coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1', ENCORE_AWAY_AFTER_MS: '2000' },
		demoLibrary: [[...DEMO_LIBRARY, { file: 'flow10-long.wav', seconds: 40, hz: [220] }], { scope: 'test' }]
	});

	/** Jo's song on stage, paused by Sam, with Sam's drawer open at its playback row. */
	async function joOnStage(world: World): Promise<{ sam: Page; jo: Page }> {
		await startFakeWorker(world, { seconds: 40 });
		const jo = await world.openPhone('Jo');
		const sam = await world.openPhone('Sam');
		await readySong(world, jo, 'flow10-long');
		await queueReady(jo, 'flow10-long');
		await sam.goto('/');
		await expect(sam.locator('[data-region="nowbar"]')).toContainText('Jo', { timeout: 30_000 });
		await controls(sam);
		await sam.getByRole('group', { name: pb.label }).getByRole('button', { name: pb.pause, exact: true }).click();
		await expect(sam.getByRole('group', { name: pb.label }).getByRole('button', { name: pb.resume })).toBeVisible();
		return { sam, jo };
	}
	const skipOn = (page: Page) => page.getByRole('group', { name: pb.label }).getByRole('button').last();

	test('Take host → lock Skip → a guest’s Skip shows C-24 → host goes away → controls open after the grace → host returns', async ({
		world
	}) => {
		test.setTimeout(300_000);
		const { sam } = await joOnStage(world);
		const alex = await world.openPhone('Alex');
		expect((await alex.request.put('/api/room/settings', { data: { patch: { presenceGraceMinutes: 1 } } })).ok()).toBe(
			true
		);
		// Take host (C-22), then lock Skip on Host controls (C-23).
		await alex.goto('/room');
		await alex.locator('[data-region="host-card"]').getByRole('button', { name: en.room.hostCard.take }).click();
		await expectScreen(alex, 'C-22');
		await alex.locator('[data-region="take-host-actions"]').getByRole('button', { name: en.host.take.yes }).click();
		await alex.goto('/room/host');
		await expectScreen(alex, 'C-23');
		await alex
			.locator('[data-region="host-locks"]')
			.getByRole('switch', { name: en.host.control.skip.label, exact: true })
			.click();
		// Sam's Skip shows the lock and opens C-24.
		await expect(skipOn(sam)).toHaveAccessibleName(pb.lockedAria(pb.skip, 'Alex'), { timeout: 15_000 });
		await skipOn(sam).click();
		await expectScreen(sam, 'C-24');
		await expect(sam.locator('[data-region="locked"]')).toContainText(en.host.locked.body('Alex'));
		await sam.keyboard.press('Escape');
		// Alex's phone goes quiet: the socket closes. After the 1 min grace (and up to one 20 s sweep) Skip opens.
		await alex.goto('about:blank');
		await expect(skipOn(sam)).toHaveAccessibleName(pb.skip, { timeout: 120_000 });
		// Alex comes back: the lock is back with the phone.
		await alex.goto('/room/host');
		await expect(skipOn(sam)).toHaveAccessibleName(pb.lockedAria(pb.skip, 'Alex'), { timeout: 30_000 });
	});

	test('Host stuck, phone gone: the Server admin’s Rooms (A-19), Release host, asks first', async ({
		world,
		browser
	}) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		const admin = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await world.becomeHost(admin);
		await admin.goto('/admin/rooms');
		await expectScreen(admin, 'A-19');
		await admin.getByRole('button', { name: ar.release }).click();
		const confirm = admin.getByRole('alertdialog');
		await expect(confirm).toContainText(ar.confirmTitle('Alex'));
		await confirm.getByRole('button', { name: ar.release }).click();
		await expect(admin.getByText(ar.released('Alex'))).toBeVisible();
	});

	test('The TV drops: the Now bar warns, and Ready for tonight (H-04) has the TV row to fix', async ({ world }) => {
		const tv = await world.openTv();
		const sam = await world.openPhone('Sam');
		await tv.close();
		const bar = sam.locator('[data-region="nowbar"]');
		await expect(bar).toContainText(en.nowbar.tvReconnecting, { timeout: 30_000 });
		await sam.goto('/room');
		await expectScreen(sam, 'H-04');
		const row = sam.locator('[data-region="checks"] [data-check="tv"]');
		await expect(row).toHaveAttribute('data-look', 'not-ready', { timeout: 30_000 });
		await expect(row).toContainText(en.room.check.tv.down);
	});
});
