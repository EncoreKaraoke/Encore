// THE TV LOBBY NAMES THE SONG BEING MADE AND ITS WAIT (proposal 44 PR 2, #1425): what the singer's phone says,
// for the soonest song in rotation. One song is made first so the room has history; then Maya's song hangs on its
// stems step, so the phone card and the TV lobby read the same wait at the same moment ("under a minute": the
// fixture tracks are 8 s and the fake worker is quick), and later the same overdue line. Without history, the lobby
// keeps today's words; with two songs pending it names the soonest, and with a failed turn first it names no wait.
// `LOBBY_WAIT_OUT=<dir>` writes TV frames of each at 1920 and 1280.
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openQueue } from '../../world/actors';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = process.env.LOBBY_WAIT_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

/** One song made end to end, quickly, so the next one has a history to be timed against. */
async function makeHistory(world: World): Promise<void> {
	const quick = await startFakeWorker(world, { workerId: 'box', slowMs: 150, ranAsAsked: true });
	const theo = await world.openPhone('Theo');
	const first = await world.awaitDemoTrack('believin');
	expect((await theo.request.post('/api/process', { data: { mediaId: first.id } })).ok()).toBe(true);
	await expect
		.poll(
			async () => {
				const body = (await theo.request.get('/api/library').then((r) => r.json())) as {
					library: { id: string; lyricsRef?: string | null; instrumentalRef?: string | null }[];
				};
				return body.library.some((m) => m.id === first.id && !!m.instrumentalRef && !!m.lyricsRef);
			},
			{ timeout: 60_000, message: 'the history song never finished' }
		)
		.toBe(true);
	await quick.stop();
	// Left, not just closed: a closed phone reads `away` a minute later, and that tag landing mid-window moved the
	// lobby's strip (#2411), which the CLS check below must not see.
	expect((await theo.request.post('/api/room/leave')).ok()).toBe(true);
	await theo.close();
}

async function sing(phone: Page, world: World, query: string): Promise<void> {
	await world.awaitDemoTrack(query);
	await openBrowseFromHome(phone);
	await phone.locator(SEL.search).fill(query);
	await phone
		.locator(SEL.songRow)
		.filter({ hasText: new RegExp(query, 'i') })
		.locator(SEL.singAction)
		.first()
		.click();
	await openQueue(phone);
}

/** The TV at 1920 and 1280, as `<name>-<width>.png`; the lobby's line keeps its box, so nothing moves between them. */
async function frames(tv: Page, name: string): Promise<void> {
	if (!OUT) return;
	for (const [width, height] of [
		[1920, 1080],
		[1280, 720]
	] as const) {
		await tv.setViewportSize({ width, height });
		await tv.waitForTimeout(200);
		await tv.screenshot({ path: `${OUT}/${name}-${width}.png` });
	}
	await tv.setViewportSize({ width: 1920, height: 1080 });
}

const line = (tv: Page) => tv.locator(`${SEL.lobby} .sub`);
/** The time half of the phone card's readout ("64% · under a minute" -> "under a minute"), or the whole of it. */
const phoneWait = async (phone: Page) => {
	const text = (await phone.locator(`${SEL.processing} .stage span`).last().textContent()) ?? '';
	return text.split(' · ').at(-1)!.trim();
};

test("the lobby names the singer's song and shows the wait their phone shows, then the same overdue line", async ({
	world
}) => {
	// The history makes a separation take well under a second, so "overdue" is that plus the minute's grace.
	test.setTimeout(240_000);
	await makeHistory(world);
	const slow = await startFakeWorker(world, { workerId: 'box', hang: 'stems', keepaliveMs: 2_000, ranAsAsked: true });
	try {
		const maya = await world.openPhone('Maya');
		const tv = await world.openTv();
		await sing(maya, world, 'caroline');
		const card = maya.locator(SEL.processing).first();
		await expect(card).toContainText('under a minute', { timeout: 30_000 });
		await expect(line(tv)).toHaveText("Maya's song - under a minute", { timeout: 15_000 });
		// The same wait on both, sampled together.
		for (let i = 0; i < 8; i++) {
			const [phone, lobby] = await Promise.all([phoneWait(maya), line(tv).textContent()]);
			expect(lobby, `sample ${i}`).toBe(`Maya's song - ${phone.toLowerCase()}`);
			await tv.waitForTimeout(250);
		}
		await frames(tv, 'lobby-known');

		// From here the line's text changes and nothing else may move: CLS 0 in the lobby.
		await tv.evaluate(() => {
			const w = window as unknown as { shifts: string[] };
			w.shifts = [];
			new PerformanceObserver((list) => {
				for (const e of list.getEntries() as unknown as { sources: { node?: Element }[] }[])
					for (const s of e.sources) w.shifts.push(s.node?.className?.toString() || s.node?.nodeName || '?');
			}).observe({ type: 'layout-shift', buffered: false });
		});
		await expect(card).toContainText('Taking longer than usual', { timeout: 120_000 });
		await expect(line(tv)).toHaveText("Maya's song - taking longer than usual", { timeout: 15_000 });
		expect(
			await tv.evaluate(() => (window as unknown as { shifts: string[] }).shifts),
			'layout shift in the lobby'
		).toEqual([]);
		await frames(tv, 'lobby-overdue');
	} finally {
		await slow.stop();
	}
});

test("with no history to base a wait on, the lobby keeps today's line", async ({ world }) => {
	test.setTimeout(150_000);
	const slow = await startFakeWorker(world, { workerId: 'box', hang: 'stems', keepaliveMs: 2_000, ranAsAsked: true });
	try {
		const maya = await world.openPhone('Maya');
		const tv = await world.openTv();
		await sing(maya, world, 'caroline');
		await expect(maya.locator(SEL.processing).first()).toBeVisible({ timeout: 30_000 });
		await expect(line(tv)).toHaveText('This takes a minute', { timeout: 15_000 });
		await frames(tv, 'lobby-no-history');
	} finally {
		await slow.stop();
	}
});

test('with two songs being made, the lobby names the soonest in rotation', async ({ world }) => {
	test.setTimeout(150_000);
	await makeHistory(world);
	const slow = await startFakeWorker(world, {
		workerId: 'box',
		hang: 'stems',
		keepaliveMs: 2_000,
		ranAsAsked: true,
		concurrency: 2
	});
	try {
		const maya = await world.openPhone('Maya');
		const ana = await world.openPhone('Ana');
		const tv = await world.openTv();
		await sing(maya, world, 'caroline');
		await sing(ana, world, 'bohemian');
		await expect(tv.locator(SEL.lobby)).toContainText('2 in line', { timeout: 30_000 });
		await expect(line(tv)).toHaveText(/^Maya's song - /, { timeout: 15_000 });
		await frames(tv, 'lobby-two-pending');
	} finally {
		await slow.stop();
	}
});

test('a failed turn at the front shows no wait, while the next song is still being made', async ({ world }) => {
	test.setTimeout(180_000);
	await makeHistory(world);
	const maya = await world.openPhone('Maya');
	const ana = await world.openPhone('Ana');
	const tv = await world.openTv();
	const failing = await startFakeWorker(world, { workerId: 'bad', fail: 'stems', slowMs: 150, ranAsAsked: true });
	try {
		await sing(maya, world, 'caroline');
		// Nothing else being made: the line is the stuck turn's way out.
		await expect(line(tv)).toContainText('try again', { timeout: 60_000 });
	} finally {
		await failing.stop();
	}
	const slow = await startFakeWorker(world, { workerId: 'box', hang: 'stems', keepaliveMs: 2_000, ranAsAsked: true });
	try {
		await sing(ana, world, 'bohemian');
		await expect(ana.locator(SEL.processing).filter({ hasText: /bohemian/i })).toContainText('under a minute', {
			timeout: 30_000
		});
		// Maya's failed turn is still the soonest: no wait is named for it, and Ana's is not promoted over it.
		await expect(line(tv)).toHaveText('This takes a minute', { timeout: 15_000 });
		await expect(line(tv)).not.toContainText("'s song - ");
		await frames(tv, 'lobby-failed-front');
	} finally {
		await slow.stop();
	}
});
