// T-05 NAMES THE SONG BEING MADE AND ITS WAIT (proposal 44 PR 2, #1425, on the new TV since #2154's switch): three
// songs are made first so the room has history, then Maya's song hangs on its stems step, so the wait core sends her
// phone and T-05 read the same at the same moment (the phone's "under a minute", T-05's "Usually about a minute.": the fixture
// tracks are 8 s and the fake worker is quick), and later the same overdue line. Without history T-05 names no wait;
// with two songs being made it names the soonest and who sings first; a failed turn at the front is not passed over
// for the next song being made. `LOBBY_WAIT_OUT=<dir>` writes TV frames of each at 1920 and 1280.
//
// Dropped with the old lobby: its "2 in line" count (T-05 shows one song), the "This takes a minute" line for no
// history (T-05 names no wait then), and "the line keeps its box" (T-05 centres the footer, so only it may move).
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const OUT = process.env.LOBBY_WAIT_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

/** Three songs made end to end, quickly: the fewest T-05's "Usually about…" is worked out from (SPEED_MIN_SONGS). */
async function makeHistory(world: World): Promise<void> {
	const quick = await startFakeWorker(world, { workerId: 'box', slowMs: 150, ranAsAsked: true });
	const theo = await world.openPhone('Theo');
	for (const q of ['believin', 'prayer', 'bohemian']) {
		const song = await world.awaitDemoTrack(q);
		expect((await theo.request.post('/api/process', { data: { mediaId: song.id } })).ok()).toBe(true);
		await expect
			.poll(
				async () => {
					const body = (await theo.request.get('/api/library').then((r) => r.json())) as {
						library: { id: string; lyricsRef?: string | null; instrumentalRef?: string | null }[];
					};
					return body.library.some((m) => m.id === song.id && !!m.instrumentalRef && !!m.lyricsRef);
				},
				{ timeout: 60_000, message: `the history song ${q} never finished` }
			)
			.toBe(true);
	}
	await quick.stop();
	// Left, not just closed: a closed phone reads `away` a minute later, and that tag landing mid-window could move
	// the screen (#2411), which the CLS check below must not see.
	expect((await theo.request.post('/api/room/leave')).ok()).toBe(true);
	await theo.close();
}

/** Takes a turn on a song still to be made, from G-06's card, with a listener socket on the page first (see
 *  `wireOf`). The phone stays on `/search`, so the socket lives on. Returns the song's id. */
async function sing(phone: Page, world: World, query: string): Promise<string> {
	const track = await world.awaitDemoTrack(query);
	await listen(phone);
	await openBrowseFromHome(phone);
	await phone.locator(SEL.search).fill(query);
	await phone
		.locator(SEL.songRow)
		.filter({ hasText: new RegExp(query, 'i') })
		.locator(SEL.singAction)
		.first()
		.click();
	return track.id;
}

/** A socket on the page recording each song's last `media:status` (its stage and `wait`, the words core sends every
 *  phone). The old Queue tab's processing card printed that wait; it went with `/queue`, and no new phone screen
 *  prints it, so the phone half is read off the wire the phone is sent. */
async function listen(phone: Page): Promise<void> {
	await phone.evaluate(async () => {
		const w = window as unknown as { __media?: Record<string, { status: string; wait?: string }> };
		w.__media = {};
		const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
		ws.onmessage = (ev: MessageEvent<string>) => {
			const f = JSON.parse(ev.data);
			for (const m of (f.t === 'snapshot' || f.t === 'delta' ? (f.legacy ?? []) : f.t ? [] : [f]) as {
				type?: string;
				mediaId?: string;
				status?: string;
				wait?: string;
			}[])
				if (m.type === 'media:status' && m.mediaId && m.status)
					w.__media![m.mediaId] = { status: m.status, wait: m.wait };
		};
		await new Promise((r) => (ws.onopen = r));
		// A socket hears the room only after its hello is answered (D-01).
		ws.send(JSON.stringify({ t: 'hello' }));
	});
}

/** The last `media:status` the phone was sent for a song, or null before any. */
const wireOf = (phone: Page, mediaId: string) =>
	phone.evaluate(
		(id) =>
			(window as unknown as { __media?: Record<string, { status: string; wait?: string }> }).__media?.[id] ?? null,
		mediaId
	);

/** The TV at 1920 and 1280, as `<name>-<width>.png`. */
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

const T05 = 'main[data-ui="enc-tv"][data-screen="T-05"]';
const hero = (tv: Page) => tv.locator(`${T05} .hero`);
const foot = (tv: Page) => tv.locator(`${T05} .foot`);
/** The wait the phone was last sent for a song ("under a minute", "Taking longer than usual"), or ''. */
const phoneWait = async (phone: Page, mediaId: string) => (await wireOf(phone, mediaId))?.wait ?? '';

test("T-05 names the singer's song and the wait their phone shows, then the same overdue line", async ({ world }) => {
	// The history makes a separation take well under a second, so "overdue" is that plus the minute's grace.
	test.setTimeout(240_000);
	await makeHistory(world);
	const slow = await startFakeWorker(world, { workerId: 'box', hang: 'stems', keepaliveMs: 2_000, ranAsAsked: true });
	try {
		const maya = await world.openPhone('Maya');
		const tv = await world.openTv();
		const song = await sing(maya, world, 'caroline');
		await expect.poll(() => phoneWait(maya, song), { timeout: 30_000 }).toBe('under a minute');
		await expect(hero(tv)).toHaveText("Getting Maya's song ready", { timeout: 15_000 });
		await expect(foot(tv)).toHaveText('Usually about a minute.', { timeout: 15_000 });
		// The same wait on both, sampled together.
		for (let i = 0; i < 8; i++) {
			const [phone, line] = await Promise.all([phoneWait(maya, song), foot(tv).textContent()]);
			expect(phone.toLowerCase(), `sample ${i}: the phone`).toBe('under a minute');
			expect(line, `sample ${i}: T-05`).toBe('Usually about a minute.');
			await tv.waitForTimeout(250);
		}
		await frames(tv, 'making-known');

		// From here the footer's text changes and nothing else may move: CLS 0 on T-05.
		await tv.evaluate(() => {
			const w = window as unknown as { shifts: string[] };
			w.shifts = [];
			new PerformanceObserver((list) => {
				for (const e of list.getEntries() as unknown as { sources: { node?: Element }[] }[])
					for (const s of e.sources) w.shifts.push(s.node?.className?.toString() || s.node?.nodeName || '?');
			}).observe({ type: 'layout-shift', buffered: false });
		});
		await expect.poll(() => phoneWait(maya, song), { timeout: 120_000 }).toBe('Taking longer than usual');
		await expect(foot(tv)).toHaveText('Taking longer than usual.', { timeout: 15_000 });
		await expect(hero(tv)).toHaveText("Getting Maya's song ready");
		// The footer itself re-centres: T-05's column shrink-wraps and centres it, so a shorter line starts further
		// right, which the browser counts as a shift of that one line. The old lobby kept the line's box; here only
		// the line may move, never the hero, song or steps above it.
		const shifts = await tv.evaluate(() => (window as unknown as { shifts: string[] }).shifts);
		expect(
			shifts.filter((s) => !/^foot\b/.test(s)),
			'layout shift on T-05 beyond its own footer'
		).toEqual([]);
		await frames(tv, 'making-overdue');
	} finally {
		await slow.stop();
	}
});

test('with no history to base a wait on, T-05 names no wait', async ({ world }) => {
	test.setTimeout(150_000);
	const slow = await startFakeWorker(world, { workerId: 'box', hang: 'stems', keepaliveMs: 2_000, ranAsAsked: true });
	try {
		const maya = await world.openPhone('Maya');
		const tv = await world.openTv();
		const song = await sing(maya, world, 'caroline');
		// Being made, and with no history no wait to name.
		await expect.poll(async () => (await wireOf(maya, song))?.status ?? null, { timeout: 30_000 }).not.toBeNull();
		expect(await phoneWait(maya, song)).toBe('');
		await expect(hero(tv)).toHaveText("Getting Maya's song ready", { timeout: 15_000 });
		// Held a beat: a footer that lands late is still a wait named.
		await tv.waitForTimeout(1_000);
		await expect(tv.locator(T05)).not.toContainText('Usually');
		await frames(tv, 'making-no-history');
	} finally {
		await slow.stop();
	}
});

test('with two songs being made, T-05 names the soonest in rotation and who sings first', async ({ world }) => {
	test.setTimeout(150_000);
	// No history: the four demo tracks cannot cover three made songs and two being made, and the wait itself is the
	// first test's. Here the footer is who sings first alone.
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
		await expect(hero(tv)).toHaveText("Getting Maya's song ready", { timeout: 30_000 });
		await expect(foot(tv)).toHaveText('Ana sings first if it takes longer.', { timeout: 15_000 });
		await frames(tv, 'making-two-pending');
	} finally {
		await slow.stop();
	}
});

test('a failed turn at the front shows no wait, while the next song is still being made', async ({ world }) => {
	test.setTimeout(180_000);
	// No history, as above: what is under test is whose song T-05 shows, not the wait.
	const maya = await world.openPhone('Maya');
	const ana = await world.openPhone('Ana');
	const tv = await world.openTv();
	const failing = await startFakeWorker(world, { workerId: 'bad', fail: 'stems', slowMs: 150, ranAsAsked: true });
	try {
		await sing(maya, world, 'caroline');
		// Nothing else being made: the screen is the stuck turn's way out.
		await expect(hero(tv)).toHaveText("Maya's song can't be made", { timeout: 60_000 });
		await expect(foot(tv)).toHaveText('Maya keeps their spot and can pick another.');
	} finally {
		await failing.stop();
	}
	const slow = await startFakeWorker(world, { workerId: 'box', hang: 'stems', keepaliveMs: 2_000, ranAsAsked: true });
	try {
		const song = await sing(ana, world, 'bohemian');
		await expect.poll(async () => (await wireOf(ana, song))?.status ?? null, { timeout: 30_000 }).not.toBeNull();
		// Maya's failed turn is still the soonest: Ana's song is not promoted over it.
		await tv.waitForTimeout(1_000);
		await expect(tv.locator('main[data-ui="enc-tv"]')).not.toContainText("Getting Ana's song ready");
		await frames(tv, 'making-failed-front');
	} finally {
		await slow.stop();
	}
});
