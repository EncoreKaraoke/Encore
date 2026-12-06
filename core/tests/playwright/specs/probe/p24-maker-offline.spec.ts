// PROPOSAL 24, PR 1: WITH NO KARAOKE MAKER, THE ROOM KNOWS BEFORE ANYONE PICKS. The phones and the TV learned "no maker"
// only from a turn that had already died, so the first pick of an offline night always failed. `queue:sync` now
// carries `canMake`, one boolean, and the TV lobby says "Can't make new karaoke right now" from it with nothing
// queued. Two nights: the worker never connects (said once the 10 s boot grace runs out), and the worker drops
// mid-night (said after the same grace from the loss).
// `MAKER_SHOTS=<dir>` also writes TV 1920 and phone 390 and 320 stills.
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openLine } from '../../world/actors';
import { t } from '$lib/copy/en-tv';

// The new TV's line for it (AR-39's `box.maker`), one sentence where the old lobby had two.
const NO_MAKER = t.tv.box.maker;

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });
/** The hub's MAKER_GRACE_MS, plus one broadcast and a loaded host. */
const AFTER_GRACE_MS = 20_000;
/** One broadcast: a worker's hello turns it straight back on. */
const ONE_BROADCAST_MS = 5_000;

const shotsDir = process.env.MAKER_SHOTS;
if (shotsDir) mkdirSync(shotsDir, { recursive: true });
async function shoot(page: Page, name: string): Promise<void> {
	if (shotsDir) await page.screenshot({ path: join(shotsDir, `${name}.png`) });
}
/** The phone's Sing tab at 390 and at 320, unchanged by this PR (its copy moves in PR 2). */
async function shootPhone(phone: Page, name: string): Promise<void> {
	if (!shotsDir) return;
	await openBrowseFromHome(phone);
	await shoot(phone, `phone-390-${name}`);
	await phone.setViewportSize({ width: 320, height: 568 });
	await shoot(phone, `phone-320-${name}`);
	await phone.setViewportSize({ width: 390, height: 844 });
}

/** The first `queue:sync` a fresh socket is sent, as a guest's phone receives it. */
async function firstSync(phone: Page): Promise<Record<string, unknown>> {
	return phone.evaluate(
		() =>
			new Promise<Record<string, unknown>>((resolve) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onmessage = (ev: MessageEvent<string>) => {
					const f = JSON.parse(ev.data);
					for (const m of (f.t === 'snapshot' || f.t === 'delta' ? (f.legacy ?? []) : f.t ? [] : [f]) as Record<
						string,
						unknown
					>[]) {
						if (m.type === 'queue:sync') {
							ws.close();
							resolve(m);
							return;
						}
					}
				};
			})
	);
}

test('with no worker ever connected, the TV lobby says so before anyone picks, and a worker turns it off', async ({
	world
}) => {
	test.setTimeout(120_000);
	const tv = await world.openTv();
	const maya = await world.openPhone('Maya');
	const lobby = tv.locator(SEL.tvFrame);
	await expect(tv.locator(SEL.tvLobby)).toBeVisible();
	// Boot counts as a loss, so it says so once the boot grace has run out: a core restart is not a "can't make".
	await expect(lobby, 'nothing is queued, so only the room verdict can say this').toContainText(NO_MAKER, {
		timeout: AFTER_GRACE_MS
	});

	// The verdict rides the sync as one boolean, and nothing about the workers rides with it.
	const sync = await firstSync(maya);
	expect(sync.canMake).toBe(false);
	expect(Object.keys(sync).filter((k) => /worker|host/i.test(k))).toEqual([]);
	await shoot(tv, 'tv-1920-no-maker-from-start');
	await shootPhone(maya, 'sing-no-maker-from-start');

	const worker = await startFakeWorker(world);
	try {
		await expect(lobby).not.toContainText(NO_MAKER, { timeout: ONE_BROADCAST_MS });
		expect((await firstSync(maya)).canMake).toBe(true);
		await shoot(tv, 'tv-1920-maker-joined');
	} finally {
		await worker.stop();
	}
});

test('a worker that drops mid-night: nothing changes inside the grace, then the TV lobby says so, and back', async ({
	world
}) => {
	test.setTimeout(150_000);
	let worker = await startFakeWorker(world);
	const tv = await world.openTv();
	const maya = await world.openPhone('Maya');
	const lobby = tv.locator(SEL.tvFrame);
	try {
		await expect(tv.locator(SEL.tvLobby)).toBeVisible();
		await expect(lobby).not.toContainText(NO_MAKER);
		await shoot(tv, 'tv-1920-maker-online');
		await shootPhone(maya, 'sing-maker-online');

		// A blip: the worker is back inside the grace, so no screen ever said "can't make".
		await worker.stop();
		worker = await startFakeWorker(world);
		const blipEnd = Date.now() + 12_000;
		while (Date.now() < blipEnd) {
			expect(await lobby.innerText(), 'a reconnect inside the grace must change nothing on screen').not.toContain(
				NO_MAKER
			);
			await tv.waitForTimeout(500);
		}

		// Gone for good: the lobby holds still through the grace, then says it, before anyone has picked.
		await worker.stop();
		const lost = Date.now();
		await expect(lobby).toContainText(NO_MAKER, { timeout: AFTER_GRACE_MS });
		expect(Date.now() - lost, 'not before the 10 s grace').toBeGreaterThanOrEqual(9_000);
		expect((await firstSync(maya)).canMake).toBe(false);
		await shoot(tv, 'tv-1920-maker-dropped');
		await shootPhone(maya, 'sing-maker-dropped');

		worker = await startFakeWorker(world);
		await expect(lobby).not.toContainText(NO_MAKER, { timeout: ONE_BROADCAST_MS });
	} finally {
		await worker.stop();
	}
});

// A MIXED FLEET (the #1266 review): a worker that can still separate stays, so the turn in flight is never
// `unservable`, but nothing can align, so the room can't make karaoke: the room's verdict says so, and the turn is not
// failed for it. The stems-only worker joins BEFORE the full one leaves, so no moment has no capable worker for the
// job. (The old Queue tab's stalled card went with `/queue`; a held row past the TTL is p21-no-dead-ends.spec.ts's.)
test('a turn in flight when the room loses its maker: the room says it cannot make karaoke, and the turn is not failed', async ({
	world
}) => {
	test.setTimeout(150_000);
	const full = await startFakeWorker(world, { claim: 'none' });
	let stemsOnly: Awaited<ReturnType<typeof startFakeWorker>> | undefined;
	const maya = await world.openPhone('Maya');
	try {
		await openBrowseFromHome(maya);
		await maya.locator(SEL.search).fill('caroline');
		await maya.locator(SEL.sing).first().click();
		await expect(maya.locator(SEL.added).first(), 'the turn is taken').toBeVisible({ timeout: 15_000 });
		// The drawer's line (H-02): her row, in flight.
		await openLine(maya);
		const row = maya.locator('[data-region="line"] [data-line-row]', { hasText: /caroline/i });
		await expect(row, 'the turn is in flight').toBeAttached({ timeout: 10_000 });

		stemsOnly = await startFakeWorker(world, { claim: 'none', capabilities: ['fetch:ytdlp', 'stems'] });
		await full.stop();
		await expect.poll(async () => (await firstSync(maya)).canMake, { timeout: AFTER_GRACE_MS }).toBe(false);
		await expect(row).toBeAttached();
		await expect(row, 'a servable turn was failed').not.toHaveClass(/\berr\b/);
	} finally {
		await stemsOnly?.stop();
		await full.stop();
	}
});
