// ENC-QA-014 (#2155): flow 10 · Running the night, anyone fixes a moment, step by step on its diagram
// (EncoreUI-Assets flows/10-host-run.md), on an ENCORE_FIXTURES=1 build, on a 390 phone and a 1280 laptop. Sam is a
// guest; Alex is the host where a step has one. An action sends its op to the real room, which has no such turn
// (D-32), so its step checks the op was sent, then loads the state it leads to. "Host ends" is the invite left
// unanswered and Stop being host. The real-room tests: take host, lock Skip, a guest's Skip shows C-24, the host's
// phone goes away and the controls open after the grace, and they lock again when the host is back; the Server
// admin's Release host (A-19) for a host whose phone is gone; and a TV that drops.
// Not here: the drag in the line (the line editing suite's, QA-12) and "Already skipped by Sam" (a race).
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom } from '../../world/flow-room';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { sendPlayerCommand, serverPlayback } from '../../world/playback';
import { toastSaying } from '../../world/toast';
import { en } from '$lib/copy/en';
import { t as adminEn } from '$lib/copy/en-admin';

const ar = adminEn.admin.rooms;

const QUICK = { timeout: 5_000 };
const VIEWPORTS = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } };
// `/now` is the Now page on a phone (ENC-NGNOW-001) and Now in place wide (#6040): the song card is in either.
const DRAWER = '[data-drawer], [data-region="now-page"], [data-region="now-in-place"]';

type Op = { op: string; [k: string]: unknown };
/** Every `cmd` op the page sends from now on, read off its socket (kept across reloads). */
async function watchOps(page: Page): Promise<() => Promise<Op[]>> {
	await page.addInitScript(() => {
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
	return () => page.evaluate(() => (window as unknown as { __ops: Op[] }).__ops);
}

/** Every toast text the page has shown since its next load, kept as each appears: a sheet opening dismisses every
 *  toast (ResponsiveSheet), so a toast a Skip's sheet closes at once is still counted (#3617). */
async function watchToasts(page: Page): Promise<() => Promise<string[]>> {
	await page.addInitScript(() => {
		const w = window as unknown as { __toasts: string[] };
		w.__toasts = [];
		new MutationObserver(() => {
			for (const el of document.querySelectorAll('[data-region="toast"]')) {
				const text = el.textContent?.trim() ?? '';
				if (text && !w.__toasts.includes(text)) w.__toasts.push(text);
			}
		}).observe(document, { subtree: true, childList: true, characterData: true });
	});
	return () => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);
}

/** Sam on `path` at `size`, ops recorded, the TV on `/tv`; `stage()` is the turn on stage in Sam's fixture room. */
async function sam(room: FlowRoom, path: string, size: { width: number; height: number }) {
	const { guest, tv } = await room.open('theo', { guest: path, host: '/search', tv: '/tv' });
	const ops = await watchOps(guest.page);
	await guest.connected(() => guest.page.reload());
	await guest.page.setViewportSize(size);
	const stage = () => {
		const turnId = guest.room()?.now?.turnId;
		expect(turnId, 'a turn on stage').toBeTruthy();
		return turnId as string;
	};
	return { page: guest.page, tv: tv.page, ops, stage };
}

/** The turn on stage in the real room, as `page`'s own socket is told on a fresh connect. */
const stageOf = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<string | undefined>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onmessage = (m) => {
					const f = JSON.parse(String(m.data)) as { t?: string; room?: { now?: { turnId?: string } } };
					if (f.t !== 'snapshot') return;
					ws.close();
					resolve(f.room?.now?.turnId);
				};
				ws.onerror = () => reject(new Error('snapshot socket failed'));
			})
	);

for (const [vp, size] of Object.entries(VIEWPORTS)) {
	test.describe(vp, () => {
		test(`Flow 10 · no host: the Now bar's drawer has Pause and Skip; Pause → Paused, the TV says so (${vp})`, async ({
			room
		}) => {
			const { page, tv, ops } = await sam(room, '/now', size);
			await room.load('theo');
			await expectScreen(page, 'H-05');
			const card = page.locator(DRAWER).locator('[data-region="song-card"]');
			await expect(card.getByRole('button', { name: /^Pause/ })).toBeVisible(QUICK);
			await expect(card.getByRole('button', { name: /^Skip/ })).toBeVisible(QUICK);
			await card.getByRole('button', { name: /^Pause/ }).click();
			await expect.poll(ops).toContainEqual({ op: 'play.pause' });
			await room.load('theo', 'paused');
			await expect(card).toContainText('Paused', QUICK);
			await expect(card.getByRole('button', { name: /^Resume/ })).toBeVisible(QUICK);
			await expectScreen(tv, 'T-04');
			await expect(tv.locator('[data-region="band"]')).toBeVisible(QUICK);
		});

		test(`Flow 10 · Skip → the TV's band names it, then the next song is up (${vp})`, async ({ room }) => {
			const { page, tv, ops, stage } = await sam(room, '/now', size);
			await room.load('theo');
			const turnId = stage();
			await page.locator(DRAWER).getByRole('button', { name: /^Skip/ }).first().click();
			// Skipping someone else's song asks first when it has a confirm; either way the op goes.
			const confirm = page.getByRole('alertdialog').getByRole('button', { name: /^Skip/ });
			if (await confirm.isVisible().catch(() => false)) await confirm.click();
			await expect.poll(ops).toContainEqual({ op: 'play.skip', turnId });
			await room.load('theo', 'T-06/skipped');
			await expectScreen(tv, 'T-02');
			await expect(tv.locator('[data-region="band"]')).toBeVisible(QUICK);
			await expect(tv.locator('[data-screen="T-02"]')).toContainText('Dancing Queen', QUICK);
		});

		test(`Flow 10 · the line: every song has Remove with no host; People → a person → Remove from the room (${vp})`, async ({
			room
		}) => {
			const { page } = await sam(room, '/line', size);
			await room.load('theo');
			await expectScreen(page, 'H-06');
			const rows = page.locator('[data-region="line"] [data-line-row]');
			await expect(rows).toHaveCount(4, QUICK);
			for (const row of await rows.all()) await expect(row).toContainText('Remove', QUICK);
			await page.goto('/room/people?at=theo');
			await expectScreen(page, 'C-10');
			await expect(page.locator('[data-screen="C-10"] [data-person="priya"]')).toBeVisible(QUICK);
			await page.goto('/room/people/priya?at=theo');
			await expectScreen(page, 'C-11');
			await expect(page.getByRole('button', { name: 'Remove from the room' })).toBeVisible(QUICK);
		});

		test(`Flow 10 · Alex is host with Skip locked: Sam's Skip toasts "Alex locked this", Ask Alex, own songs still work (${vp})`, async ({
			room
		}) => {
			const { page } = await sam(room, '/now', size);
			await room.load('duet');
			await page.locator(DRAWER).getByRole('button', { name: /^Skip/ }).first().click();
			const locked = toastSaying(page, en.host.locked.toast('Alex'));
			await expect(locked).toBeVisible(QUICK);
			await expect(locked.getByRole('button', { name: 'Ask Alex' })).toBeVisible(QUICK);
			await expect(page.getByRole('dialog', { name: /locked/ })).toHaveCount(0);
			// Sam's own Valerie keeps its Remove; the others' rows have none.
			const mine = page.locator('[data-region="line"] [data-line-row]', { hasText: 'Valerie' });
			await expect(mine).toContainText('Remove', QUICK);
		});

		test(`Flow 10 · taking host: C-22, Who can do what with nothing locked, Lock everything, a hand-over invite (${vp})`, async ({
			room
		}) => {
			const { page } = await sam(room, '/room', size);
			// Someone else is host: Ask them.
			await page.goto('/room?at=theo&host=alex&state=take-host');
			await room.load('theo', undefined, { host: 'alex' });
			await expectScreen(page, 'C-22');
			await expect(page.locator('[data-region="take-host"]')).toContainText('Alex is the host', QUICK);
			await expect(page.locator('[data-region="take-host"]').getByRole('button', { name: 'Ask Alex' })).toBeVisible(
				QUICK
			);
			// This phone is host: C-23, nothing locked, then everything.
			await page.goto('/room/host?at=theo&host=me');
			await room.load('theo', undefined, { host: 'me' });
			await expectScreen(page, 'C-23');
			// Seven Anyone / Host rows: all Anyone, then under Lock everything all Host (AT-SET-21, 22).
			const rows = page.locator('[data-region="host-locks"] [role="group"]');
			await expect(rows).toHaveCount(7, QUICK);
			const picked = (who: string) => rows.getByRole('radio', { name: who, checked: true });
			await expect(picked('Anyone')).toHaveCount(7, QUICK);
			await room.load('theo', 'lock-all', { host: 'me' });
			await expect(picked('Host')).toHaveCount(7, QUICK);
			// Alex hands host to this phone: C-25, 2 minutes to answer.
			await page.goto('/?at=theo&host=alex&state=become-host');
			await room.load('theo', 'become-host', { host: 'alex' });
			await expectScreen(page, 'C-25');
			const invite = page.locator('[data-region="become-host"]');
			// R5-66: the question is the sheet's description, and the time left is the countdown chip.
			await expect(invite).toHaveAttribute('aria-description', 'Alex wants to make you the host', QUICK);
			await expect(invite.getByRole('timer', { name: /^Expires in [12]:\d\d$/ })).toBeVisible(QUICK);
			await expect(invite.getByRole('button', { name: 'Accept' })).toBeVisible(QUICK);
		});

		test(`Flow 10 · the line empty after a skip: the TV says the mic is free (${vp})`, async ({ room }) => {
			const { tv } = await sam(room, '/now', size);
			await room.load('doors', 'T-02/empty');
			await expectScreen(tv, 'T-02');
			await expect(tv.locator('[data-screen="T-02"]')).toContainText('The mic is free', QUICK);
			// The fixture room is at warm-up, whose card says to pick one, so the hero's line doesn't say it too (#4657).
			await expect(tv.locator('[data-screen="T-02"]')).toContainText('Come on in. Pick an easy one.', QUICK);
			await expect(tv.locator('[data-screen="T-02"]')).not.toContainText('Pick a song on your phone');
		});
	});
}

test.describe('host ends', () => {
	test('Flow 10 · no answer in 2 min: Become host? (C-25) says the invite expired', async ({ room }) => {
		const { page } = await sam(room, '/?host=alex&state=become-host-expired', VIEWPORTS.phone);
		await room.load('theo', 'become-host-expired', { host: 'alex' });
		await expectScreen(page, 'C-25');
		await expect(page.locator('[data-region="become-host"]')).toContainText(en.host.invite.expiredTitle, QUICK);
	});

	test('Flow 10 · Stop being host asks in its row first, then sends the release (DELETE /api/room/host)', async ({
		room
	}) => {
		const { page } = await sam(room, '/room/host?host=me', VIEWPORTS.phone);
		await room.load('theo', undefined, { host: 'me' });
		await expectScreen(page, 'C-23');
		const release = page.waitForRequest((r) => r.url().endsWith('/api/room/host') && r.method() === 'DELETE');
		const actions = page.locator('[data-region="host-actions"]');
		await actions.getByRole('button', { name: en.confirm.stopHost.yes, exact: true }).click();
		await actions
			.getByRole('group', { name: en.confirm.stopHost.title })
			.getByRole('button', { name: en.confirm.inRow.stopAct, exact: true })
			.click();
		await release;
	});
});

test.describe('a real room', () => {
	// Away within 1.5 s of the host's phone closing (D-20), so the 1-minute grace is the whole wait.
	test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_AWAY_AFTER_MS: '1500' } });

	// C-24-AT-05 (PH-06) end to end; the hub refusing `play.skip` with `locked` is playback-cmd.test's.
	test('Flow 10 · take host → lock Skip → a guest’s Skip shows C-24 → host away → open after the grace → host back', async ({
		world,
		browser
	}) => {
		test.setTimeout(240_000);
		const worker = await startFakeWorker(world, { seconds: 600 });
		try {
			const alex = await world.openPhone('Alex');
			const sam = await world.openPhone('Sam');
			const jo = await world.openPhone('Jo');
			for (const q of ['caroline', 'prayer', 'believin']) await readySong(world, alex, q);
			// Three songs, so a skip still leaves one on stage for the last step.
			await queueReady(alex, 'caroline');
			await queueReady(jo, 'prayer');
			await queueReady(sam, 'believin');
			// #5218: the demo tracks are 8 s (seed.ts), and with no TV the room plays them out, so all three would be done
			// inside the grace. Jo, never reloaded, holds the stage paused; a Skip still works on a paused song.
			await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).not.toBeNull();
			await sendPlayerCommand(jo, { cmd: 'pause' });
			await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
			const put = await sam.request.put('/api/room/settings', { data: { patch: { presenceGraceMinutes: 1 } } });
			expect(put.status(), 'the grace set to its 1 minute floor').toBe(200);

			// Alex takes host on Room settings (C-22), then sets Skip to Host on Who can do what (C-23).
			await alex.goto('/room');
			await alex.getByRole('button', { name: 'Take host' }).first().click();
			await expectScreen(alex, 'C-22');
			await alex.locator('[data-region="sheet-foot"]').getByRole('button', { name: 'Take host' }).click();
			await alex.goto('/room/host');
			await expectScreen(alex, 'C-23');
			const skipLock = alex
				.locator('[data-region="host-locks"]')
				.getByRole('group', { name: 'Skip', exact: true })
				.getByRole('radio', { name: 'Host' });
			await skipLock.click();
			await expect(skipLock).toHaveAttribute('aria-checked', 'true');

			// Sam's Skip shows the lock: a tap toasts, and opens nothing.
			await sam.goto('/now');
			const skip = sam.locator(DRAWER).getByRole('button', { name: /^Skip/ }).first();
			const locked = toastSaying(sam, en.host.locked.toast('Alex'));
			await skip.click();
			await expect(locked.getByRole('button', { name: 'Ask Alex' })).toBeVisible(QUICK);

			// Alex's phone goes away; a minute later the controls open: Sam's Skip skips the turn on stage, and not before.
			const kept = await alex.context().storageState();
			await alex.context().close();
			const closedAt = Date.now();
			const ops = await watchOps(sam);
			// C-24-AT-05: when the locks lift, the guest is told why (the toast shows once, so it is watched from now).
			const toasts = await watchToasts(sam);
			await sam.reload();
			const turnId = await stageOf(sam);
			expect(turnId, 'a turn on stage').toBeTruthy();
			let triedAt = 0;
			await expect(async () => {
				// A try that still finds the lock only toasts; it opens nothing to close.
				triedAt = Date.now();
				await sam.locator(DRAWER).getByRole('button', { name: /^Skip/ }).first().click();
				const confirm = sam.getByRole('alertdialog').getByRole('button', { name: /^Skip/ });
				if (await confirm.isVisible().catch(() => false)) await confirm.click();
				expect(await ops()).toContainEqual({ op: 'play.skip', turnId });
			}).toPass({ timeout: 120_000, intervals: [5_000] });
			// The grace is 1 minute and away comes within 1.5 s: a lock dropped as soon as the host left fails here.
			expect(triedAt - closedAt, 'the first Skip that got through, ms after the host left').toBeGreaterThanOrEqual(
				55_000
			);
			// Every try before it met the lock and sent nothing.
			expect((await ops()).filter((o) => o.op === 'play.skip')).toEqual([{ op: 'play.skip', turnId }]);
			// Up to one membership sweep (20 s) after the Skip got through (room.ts hostAwaySweep).
			const open = en.toast.host.open('Alex');
			await expect
				.poll(async () => (await toasts()).some((s) => s.includes(open)), { timeout: 30_000, message: open })
				.toBe(true);

			// Alex is back: the lock holds again. A tap before Sam's phone hears it asks to confirm instead: that ask is
			// dismissed, so no try ever skips a song, and the next tap meets the lock.
			let onStage: string | undefined;
			await expect
				.poll(async () => (onStage = await stageOf(sam)), { message: 'the next song is up', timeout: 30_000 })
				.toMatch(new RegExp(`^(?!${turnId}$).+`));
			// The next song is held too, so it is still on stage for the taps below (#5218).
			await sendPlayerCommand(jo, { cmd: 'pause' });
			await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
			const back = await (await browser.newContext({ baseURL: world.baseURL, storageState: kept })).newPage();
			await back.goto('/room/host');
			await expect(back.locator('[data-region="host-locks"]')).toBeVisible(QUICK);
			const asks = sam.getByRole('alertdialog');
			await expect(async () => {
				if (await asks.isVisible()) await sam.keyboard.press('Escape');
				await expect(asks).toBeHidden({ timeout: 1_000 });
				await sam.locator(DRAWER).getByRole('button', { name: /^Skip/ }).first().click();
				await expect(locked).toBeVisible({ timeout: 1_500 });
			}).toPass({ timeout: 30_000, intervals: [2_000] });
			expect(await stageOf(sam), 'no song was skipped once Alex was back').toBe(onStage);
		} finally {
			await worker.stop();
		}
	});

	test('Flow 10 · host stuck, phone gone: the Server admin’s Rooms (A-19), Release host, asks first', async ({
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
		// The toast on screen: the toaster's hidden live region carries the same words (#5449).
		await expect(toastSaying(admin, ar.released('Alex'))).toBeVisible();
	});

	test('Flow 10 · the TV drops: the Now bar warns, and the TV check is to fix', async ({ world }) => {
		const tv = await world.openTv();
		const sam = await world.openPhone('Sam');
		await tv.close();
		await expect(sam.locator('[data-region="nowbar"]')).toContainText(en.nowbar.tvReconnecting, { timeout: 30_000 });
		// ENC-NGSET-003 took Ready for tonight off Room settings: the phone's own read of the checks says it.
		const tvCheck = async () => {
			const res = await sam.request.get('/api/room/checks');
			return ((await res.json()) as { data: { id: string; state: string }[] }).data.find((c) => c.id === 'tv')?.state;
		};
		await expect.poll(tvCheck, { timeout: 30_000 }).toBe('not-ready');
	});
});
