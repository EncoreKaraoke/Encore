// ENC-TVF-007 (#2126, TV-43, TV-44, TVS-34): the new TV's lifecycle, on the page. Hidden, it schedules no frames;
// visible again, it asks the server for the room whole ({t:'resync'}) and repaints from that snapshot. A reload
// mid-song rebuilds the same screen, stage, line and notices from the server, since nothing lives only in memory.
// The audio context's suspend and the wake lock are tests/unit/lib/tv/clock.test.ts: the new TV makes no context
// until its player (T-04) lands.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

/** Counts the page's requestAnimationFrame calls, its resync asks and the snapshots it hears, and lets the test say
 *  the page is hidden or shown. */
function lifecycleProbe() {
	const w = window as unknown as {
		__raf: number;
		__resyncs: number;
		__snapshots: number;
		__hidden: boolean;
		__show: (h: boolean) => void;
	};
	w.__raf = 0;
	w.__resyncs = 0;
	w.__snapshots = 0;
	w.__hidden = false;
	const raf = window.requestAnimationFrame.bind(window);
	window.requestAnimationFrame = (cb) => (w.__raf++, raf(cb));
	const send = WebSocket.prototype.send;
	WebSocket.prototype.send = function (data) {
		if (typeof data === 'string' && data.startsWith('{"t":"resync"')) w.__resyncs++;
		return send.call(this, data);
	};
	const Ws = window.WebSocket;
	window.WebSocket = class extends Ws {
		constructor(...a: ConstructorParameters<typeof WebSocket>) {
			super(...a);
			this.addEventListener('message', (e) => {
				if (typeof e.data === 'string' && e.data.startsWith('{"t":"snapshot"')) w.__snapshots++;
			});
		}
	};
	Object.defineProperty(document, 'hidden', { get: () => w.__hidden });
	Object.defineProperty(document, 'visibilityState', { get: () => (w.__hidden ? 'hidden' : 'visible') });
	w.__show = (h) => {
		w.__hidden = h;
		document.dispatchEvent(new Event('visibilitychange'));
	};
}

const show = (page: Page, hidden: boolean) =>
	page.evaluate((h) => (window as unknown as { __show: (h: boolean) => void }).__show(h), hidden);
const probe = (page: Page) =>
	page.evaluate(() => {
		const w = window as unknown as { __raf: number; __resyncs: number; __snapshots: number };
		return { raf: w.__raf, resyncs: w.__resyncs, snapshots: w.__snapshots };
	});
const rafs = async (page: Page) => (await probe(page)).raf;

test('TV-43: hidden, no frame is asked for, even when the screen refits; visible again, the page resyncs', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02', init: lifecycleProbe });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-02');
		await show(tv.page, true);
		const before = await probe(tv.page);
		// A resize makes every fit pass ask frame.ts for a frame; with the loop stopped none is requested.
		await tv.page.setViewportSize({ width: 961, height: 541 });
		await tv.page.waitForTimeout(1_000);
		expect(await rafs(tv.page)).toBe(before.raf);
		expect((await probe(tv.page)).resyncs).toBe(before.resyncs);
		await show(tv.page, false);
		// TVS-34: one resync, its snapshot comes back, and the frames run again.
		await expect.poll(async () => (await probe(tv.page)).resyncs).toBe(before.resyncs + 1);
		await expect.poll(async () => (await probe(tv.page)).snapshots).toBeGreaterThan(before.snapshots);
		await expect.poll(() => rafs(tv.page)).toBeGreaterThan(before.raf);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-02');
	} finally {
		await tv.close();
	}
});

test('TV-44: a reload mid-song rebuilds the same screen, stage, line and notices from the server', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo' });
	try {
		const rooms: Record<string, unknown>[] = [];
		tv.page.on('websocket', (ws) =>
			ws.on('framereceived', ({ payload }) => {
				if (typeof payload === 'string' && payload.startsWith('{"t":"snapshot"'))
					rooms.push((JSON.parse(payload) as { room: Record<string, unknown> }).room);
			})
		);
		await tv.page.reload();
		await expect.poll(() => rooms.length).toBeGreaterThan(0);
		const screen = await tv.root.getAttribute('data-screen');
		const first = rooms.at(-1)!;
		// The fixture's song is on stage: this is mid-song.
		expect((first.now as { state: string } | null)?.state).toBe('playing');
		const n = rooms.length;
		await tv.page.reload();
		await expect.poll(() => rooms.length).toBeGreaterThan(n);
		const again = rooms.at(-1)!;
		await expect(tv.root).toHaveAttribute('data-screen', screen!);
		// The fixture door loads its moment again on a reload, and its song plays on from that load (T-04's
		// `loadedAt`), so the playhead's anchor is the one thing that may move; the stage is otherwise the same.
		const stage = (r: Record<string, unknown>) => ({ ...(r.now as object), positionAt: null });
		expect(stage(again), 'now').toEqual(stage(first));
		for (const k of ['scene', 'line', 'nextUp', 'notices'] as const) expect(again[k], k).toEqual(first[k]);
	} finally {
		await tv.close();
	}
});
