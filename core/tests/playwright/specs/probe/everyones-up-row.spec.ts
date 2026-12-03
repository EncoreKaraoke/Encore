// "Everyone's up" (proposal 41, PR 1), in a real room: a TV and two phones. Maya is singing; Theo's song waits.
// Theo presses the **Everyone** chip on his own row: his row reads "Everyone" with the room's gold dot, Maya's reads
// "Everyone · from Theo" with no toggle (it is not hers), and the server holds the label. Pressing it again takes it
// back. Then what host-only means, by hand on Maya's own socket: as a guest she is refused on Theo's song; signed in
// as the host she may set it; and nobody, the host included, may flip the song on stage. The turn never moves.
// See docs/FRONTEND.md § Everyone's up and docs/SERVER.md § The for-room op.
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { HELLO, legacyEvents } from '../../world/frames';
import { openQueue, queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import type { QueueEntry } from '$lib/contract';

const OUT = process.env.P41_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

const SECS = 60;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

const TOGGLE = '[data-testid="row-for-room"]';

/** The server's queue, from a probe socket's hello, so an assertion reads what the hub committed, not a phone's guess. */
async function serverQueue(baseURL: string): Promise<QueueEntry[]> {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=probe`);
		const timer = setTimeout(() => reject(new Error('no queue:sync within 5 s')), 5_000);
		ws.onopen = () => ws.send(HELLO);
		ws.onmessage = (ev: MessageEvent) => {
			for (const e of legacyEvents(ev.data) as { type: string; entries?: QueueEntry[] }[]) {
				if (e.type !== 'queue:sync') continue;
				clearTimeout(timer);
				ws.close();
				resolve(e.entries ?? []);
				return;
			}
		};
		ws.onerror = () => reject(new Error(`websocket error against ${baseURL}`));
	});
}

/** Pass a phone's own app socket through, so a frame sent on it carries that phone's cookies exactly as its app's do,
 *  and collect what the server rejects on it. Re-wired on every reconnect (a reload after signing in as the host). */
async function tap(page: Page) {
	const wire = { send: (_m: string) => {}, rejects: [] as string[] };
	await page.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		wire.send = (m) => server.send(m);
		server.onMessage((m) => {
			for (const e of legacyEvents(m) as { type: string; reason?: string }[])
				if (e.type === 'op:reject') wire.rejects.push(e.reason ?? '');
			ws.send(m);
		});
		ws.onMessage((m) => server.send(m));
	});
	let n = 0;
	const forRoom = (id: string, on: boolean) =>
		wire.send(
			JSON.stringify({
				type: 'queue:command',
				command: { clientOpId: `probe-${Date.now()}-${++n}`, op: { op: 'for-room', id, on } }
			})
		);
	return { wire, forRoom };
}

test('Theo makes his song everyone’s and takes it back; a guest cannot, the host can, and the stage is off limits', async ({
	world
}) => {
	test.setTimeout(4 * 60_000);
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		for (const q of ['caroline', 'believin']) await readySong(world, maya, q);
		const mayaSocket = await tap(maya);
		// A route catches only sockets opened after it: reload, so Maya's app socket is the tapped one.
		await maya.reload();
		const tv = await world.openTv();
		await queueReady(maya, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).toBeTruthy();
		// Paused, so Maya's song holds the stage for the whole probe.
		await sendPlayerCommand(maya, { cmd: 'pause' });
		await queueReady(theo, 'believin');
		for (const p of [maya, theo]) await openQueue(p);

		const queue = await serverQueue(world.baseURL);
		const playing = (await serverPlayback(world.baseURL)).state.currentEntryId!;
		const theos = queue.find((e) => e.status === 'queued')!;
		expect(theos).toBeTruthy();
		const flag = async () => (await serverQueue(world.baseURL)).find((e) => e.id === theos.id)?.forRoom ?? false;
		const order = async () => (await serverQueue(world.baseURL)).map((e) => `${e.id}:${e.rotationSeq}:${e.singerId}`);
		const before = await order();

		const theoRow = theo.locator(SEL.queueRow, { hasText: 'believin' });
		const mayaRow = maya.locator(SEL.queueRow, { hasText: 'believin' });
		await expect(theoRow.locator('.who')).toHaveText(/^\s*You/);
		// Only the owner's row offers it, and never on Sing.
		await expect(mayaRow.locator(TOGGLE)).toHaveCount(0);
		const toggle = theoRow.locator(TOGGLE);
		// A toggle chip (#1468): one word, its state in aria-pressed.
		await expect(toggle).toHaveText('Everyone');
		await expect(toggle).toHaveAccessibleName(/^Everyone: .*believin/i);
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		// The tap floor, at the narrowest phone too, and the row's height does not change with the label.
		const rowH = async () => (await theoRow.boundingBox())!.height;
		// After the row's `pop-in`: `boundingBox()` includes transforms, so a box read mid-entry is scaled.
		await theoRow.evaluate((r) => Promise.all(r.getAnimations({ subtree: true }).map((a) => a.finished)));
		expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		const offH = await rowH();
		if (OUT) await shoot(theo, 'theo-off');

		// Theo marks it: his row and Maya's both say so, the server holds it, and nothing moved.
		await toggle.click();
		await expect(toggle).toBeFocused();
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await expect(theoRow.locator('.who')).toHaveText(/^\s*Everyone/);
		await expect(theoRow.locator('.who')).not.toContainText('from');
		await expect(theoRow.locator('.who i.room')).toHaveCount(1);
		expect(await rowH()).toBe(offH);
		await expect.poll(flag).toBe(true);
		await expect(mayaRow.locator('.who')).toHaveText(/^\s*Everyone · from Theo/);
		await expect(mayaRow.locator('.who i.room')).toHaveCount(1);
		const gold = await theoRow.locator('.who i.room').evaluate((el) => getComputedStyle(el).backgroundColor);
		expect(gold).toBe('rgb(255, 223, 122)');
		expect(await order()).toEqual(before);
		if (OUT) {
			await shoot(theo, 'theo-on');
			await shoot(maya, 'maya-sees');
		}

		// ...and takes it back, by keyboard this time, from where focus already is.
		await theo.keyboard.press('Enter');
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		await expect.poll(flag).toBe(false);
		await expect(theoRow.locator('.who')).toHaveText(/^\s*You/);
		await expect(mayaRow.locator('.who')).toHaveText(/^\s*Theo/);
		expect(await order()).toEqual(before);

		// HOST-ONLY, part 1: Maya as a guest, by hand on her own socket (an old tab, or a curious one). Refused.
		mayaSocket.forRoom(theos.id, true);
		await expect.poll(() => mayaSocket.wire.rejects).toEqual(['only the singer or the host can change this']);
		expect(await flag()).toBe(false);

		// Part 2: Maya signs in as the host. Her NEXT socket carries the host cookie, verified at each frame: accepted.
		await world.becomeHost(maya);
		await maya.reload();
		await expect(mayaRow).toBeVisible({ timeout: 15_000 });
		mayaSocket.forRoom(theos.id, true);
		await expect.poll(flag).toBe(true);
		await expect(theoRow.locator('.who')).toHaveText(/^\s*Everyone/);
		// The host's phone still offers no toggle on someone else's row: the host's reach is the server's, not a button.
		await expect(mayaRow.locator(TOGGLE)).toHaveCount(0);
		mayaSocket.forRoom(theos.id, false);
		await expect.poll(flag).toBe(false);

		// Part 3: the song on stage is nobody's to flip, the host's own included.
		mayaSocket.forRoom(playing, true);
		await expect.poll(() => mayaSocket.wire.rejects.at(-1)).toBe('that song is not waiting');
		expect((await serverQueue(world.baseURL)).find((e) => e.id === playing)?.forRoom ?? false).toBe(false);
		expect((await serverPlayback(world.baseURL)).state.currentEntryId).toBe(playing);
		expect(await order()).toEqual(before);
		await expect(tv.locator('body')).toBeVisible();
	} finally {
		await worker.stop();
	}
});

async function shoot(page: Page, name: string): Promise<void> {
	for (const vp of [
		{ width: 390, height: 844 },
		{ width: 320, height: 568 }
	]) {
		await page.setViewportSize(vp);
		await page.waitForTimeout(400);
		await page.locator(SEL.queueRow, { hasText: 'believin' }).scrollIntoViewIfNeeded();
		await page.screenshot({ path: `${OUT}/${name}-${vp.width}.png` });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}
