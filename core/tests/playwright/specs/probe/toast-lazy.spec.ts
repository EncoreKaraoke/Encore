// The toaster loads with the first toast (#1309): no toast is lost or late, on a cold load, across a page change,
// offline under the service worker, and on a first visit whose toaster chunk fails once (from the #1394 review).
// On Discover (G-05), whose Add toasts the guest's place with Undo, and offline says it is kept on the phone. The room
// is singing (Zed and Yan queued first), so an Add waits in the line rather than starting at once.
import { test, expect, type World } from '../../world/fixtures';
import { readySong, queueReady, goOffline } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { joinData } from '../../world/join';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';
import type { Browser, Page } from '@playwright/test';

const SHELF = '[data-shelf="ready-tonight"]';
const ADDED = /^Added .*\. You're \d+(st|nd|rd|th)/;
const KEPT = 'Saved on this phone';

/** Three songs made, and the room singing: Zed's song on stage, Yan's waiting. */
async function busyRoom(world: World): Promise<void> {
	const ana = await world.openPhone('Ana');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, ana, q);
	for (const [who, q] of [
		['Zed', 'caroline'],
		['Yan', 'bohemian']
	] as const)
		await queueReady(await world.openPhone(who), q);
}

async function openDiscover(page: Page): Promise<void> {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await expect(page.locator(SHELF)).toBeVisible({ timeout: 15_000 });
}

/** Sam on Discover in a singing room. */
async function samOnDiscover(world: World): Promise<Page> {
	await busyRoom(world);
	const sam = await world.openPhone('Sam');
	await openDiscover(sam);
	return sam;
}

/** Add the Ready tonight shelf's song `n` (0-based). */
async function add(page: Page, n = 0): Promise<void> {
	await page.locator(SHELF).getByRole('button', { name: /^Add / }).nth(n).click();
}

/** Sam on a FIRST visit (no service worker yet) whose toaster chunk fails `times` times. */
async function firstVisitSam(world: World, browser: Browser, times: number) {
	await busyRoom(world);
	const ctx = await browser.newContext({
		baseURL: world.baseURL,
		serviceWorkers: 'block',
		viewport: { width: 390, height: 844 }
	});
	const sam = await ctx.newPage();
	const headers = { origin: world.baseURL };
	expect((await sam.request.post('/api/join', { data: joinData(world.code, 'Sam'), headers })).ok()).toBe(true);
	const state: { aborted: number; seen: number } = { aborted: 0, seen: 0 };
	// A predicate, not a glob: the retry's `?retry=N` URL must be counted too.
	await ctx.route(
		(u) => u.pathname.startsWith('/_app/immutable/chunks/') && u.pathname.endsWith('.js'),
		async (route) => {
			const res = await route.fetch();
			const body = await res.text();
			// svelte-sonner's own chunk: the sheet's chunk names `[data-sonner-toaster]` too (taps on a toast don't close
			// a sheet), and failing that one would break Discover itself.
			if (!body.includes('data-sonner-theme')) return route.fulfill({ response: res, body });
			state.seen++;
			if (state.aborted < times) {
				state.aborted++;
				return route.abort('failed');
			}
			return route.fulfill({ response: res, body });
		}
	);
	return { sam, state, ctx };
}

test('cold load: the first toast shows at once, lasts, and Undo works', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const host = await samOnDiscover(world);
		expect(await host.locator('[data-sonner-toaster]').count(), 'toaster mounted before any toast').toBe(0);
		const t0 = Date.now();
		await add(host);
		const undo = host.getByRole('button', { name: 'Undo' });
		// The toast follows the ack and the store's delta batches (session.ts's settleMs), so not under 3 s.
		await expect(undo).toBeVisible({ timeout: 5000 });
		console.log('first toast visible after', Date.now() - t0, 'ms');
		// The wrapper's tap floor, now scoped to its own `.toaster` (the new screens' Toaster shares the chunk).
		expect((await undo.boundingBox())!.height, 'Undo tap floor').toBeGreaterThanOrEqual(43.9);
		for (const width of [390, 320]) {
			await host.setViewportSize({ width, height: 844 });
			await host.waitForTimeout(400);
			const t = host.locator('[data-sonner-toast]').first();
			const look = await t.evaluate((el) => {
				const s = getComputedStyle(el);
				const r = el.getBoundingClientRect();
				return {
					bg: s.backgroundColor,
					border: s.border,
					radius: s.borderRadius,
					pad: s.padding,
					font: s.fontSize + ' ' + s.fontFamily.slice(0, 30),
					color: s.color,
					x: Math.round(r.x),
					w: Math.round(r.width),
					h: Math.round(r.height),
					bottom: Math.round(innerHeight - r.bottom)
				};
			});
			const sheets = await host.evaluate(
				() =>
					[...document.querySelectorAll('style,link[rel=stylesheet]')].filter((n) =>
						(n.textContent ?? '').includes('data-sonner-toaster')
					).length
			);
			console.log(JSON.stringify({ width, look, sonnerStyleTags: sheets }));
			await host.screenshot({ path: test.info().outputPath(`toast-${width}.png`) });
		}
		await host.setViewportSize({ width: 390, height: 844 });
		await undo.click();
		// The turn is gone, so the song's Add is back.
		await expect(host.locator(SHELF).getByRole('button', { name: /^Add / })).toHaveCount(3, { timeout: 10_000 });
	} finally {
		await worker.stop();
	}
});

test('a toast fired just before a page change still shows on the next page', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const host = await samOnDiscover(world);
		await add(host);
		// A client-side page change before the toast: the Now bar pill's handle opens the drawer (G-18), at /now or /line.
		await host.locator('[data-region="nowbar"] .handle').click();
		await expect(host).toHaveURL(/\/(now|line)$/);
		await expect(toast(host).getByText(ADDED)).toBeVisible({ timeout: 5000 });
	} finally {
		await worker.stop();
	}
});

test('offline, with the service worker in control, a toast still shows', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const host = await samOnDiscover(world);
		await expect.poll(() => host.evaluate(() => !!navigator.serviceWorker?.controller), { timeout: 20_000 }).toBe(true);
		await host.evaluate(() => navigator.serviceWorker.ready.then(() => true));
		await goOffline(host);
		await add(host);
		await expect(toast(host).getByText(KEPT)).toBeVisible({ timeout: 5000 });
	} finally {
		await worker.stop();
	}
});

test('offline on a first visit, before any service worker, a failure toast shows at once (#1446)', async ({
	world,
	browser
}) => {
	const worker = await startFakeWorker(world);
	try {
		const { sam: host, state } = await firstVisitSam(world, browser, 0);
		await openDiscover(host);
		await expect.poll(() => state.seen, { message: 'the toaster chunk was not fetched at idle' }).toBe(1);
		expect(await host.locator('[data-sonner-toaster]').count(), 'the prefetch mounted the toaster').toBe(0);
		await goOffline(host);
		await add(host);
		await expect(toast(host).getByText(KEPT)).toBeVisible({ timeout: 3000 });
		expect(await host.evaluate(() => navigator.onLine)).toBe(false);
	} finally {
		await worker.stop();
	}
});

// Offline before the 1 s prefetch, the chunk can't come: the toast shows at once all the same, without sonner.
test('offline on a first visit before the prefetch, the toast still shows, and goes after its 5 s', async ({
	world,
	browser
}) => {
	const worker = await startFakeWorker(world);
	try {
		const { sam: host } = await firstVisitSam(world, browser, Infinity);
		await openDiscover(host);
		await goOffline(host);
		await add(host);
		const kept = toast(host).getByText(KEPT);
		await expect(kept).toBeVisible({ timeout: 5000 });
		expect(await host.locator('[data-sonner-toaster]').count(), 'sonner came after all').toBe(0);
		await expect(kept).toBeHidden({ timeout: 8000 });
	} finally {
		await worker.stop();
	}
});

test('the chunk fails once while online: the next toast refetches it and shows', async ({ world, browser }) => {
	const worker = await startFakeWorker(world);
	try {
		const { sam: host, state } = await firstVisitSam(world, browser, 1);
		await openDiscover(host);
		await add(host, 0);
		await host.waitForTimeout(1500);
		// The first song now reads Added, so the shelf's first Add is the next song. EncToaster shows one toast at a time
		// (the newest), and a second song of Sam's waits in his songs: "Added {title} to your songs."
		await add(host, 0);
		await expect(host.locator('[data-sonner-toast]').filter({ hasText: /^\s*Added / })).toHaveCount(1, {
			timeout: 8000
		});
		await expect(host.getByRole('button', { name: 'Undo' })).toBeVisible();
		expect(state.aborted, 'the probe never failed the chunk').toBe(1);
		expect(state.seen, 'the retry did not fetch the chunk again').toBe(2);
	} finally {
		await worker.stop();
	}
});

test('the chunk fails once, then the phone goes offline and back online: toasts come back', async ({
	world,
	browser
}) => {
	const worker = await startFakeWorker(world);
	try {
		const { sam: host, state } = await firstVisitSam(world, browser, 1);
		await openDiscover(host);
		await add(host, 0);
		await host.waitForTimeout(1000);
		await host.evaluate(() => {
			(window as unknown as { onlineFired: boolean }).onlineFired = false;
			window.addEventListener('online', () => ((window as unknown as { onlineFired: boolean }).onlineFired = true));
		});
		await host.context().setOffline(true);
		await host.waitForTimeout(300);
		await host.context().setOffline(false);
		const fired = () => host.evaluate(() => (window as unknown as { onlineFired: boolean }).onlineFired);
		await expect.poll(fired, 'the blip never fired online').toBe(true);
		// EncToaster tries the chunk again on the next toast, not on `online` (the old phone layout's toaster did both).
		await add(host, 0);
		await expect(host.locator('[data-sonner-toast]').filter({ hasText: /^\s*Added / })).toHaveCount(1, {
			timeout: 8000
		});
		expect(state.seen, 'the next toast did not fetch the chunk again').toBe(2);
	} finally {
		await worker.stop();
	}
});

// The one toast of an offline first visit: no other toast follows it to retry the chunk, so `online` does.
test('the toast held while the chunk failed shows once back online', async ({ world, browser }) => {
	const worker = await startFakeWorker(world);
	try {
		const { sam, state } = await firstVisitSam(world, browser, 1);
		await openDiscover(sam);
		await add(sam, 0);
		await sam.waitForTimeout(1000);
		await sam.context().setOffline(true);
		await sam.waitForTimeout(300);
		await sam.context().setOffline(false);
		await expect(sam.locator('[data-sonner-toast]').filter({ hasText: /^\s*Added / })).toHaveCount(1, {
			timeout: 8000
		});
		expect(state.seen, 'going back online did not fetch the chunk again').toBe(2);
	} finally {
		await worker.stop();
	}
});

// #5685: a dimmed control's tap loads its reason then, and offline on a first visit that import failed, so the tap
// said nothing. Tapped at once, before the toaster's prefetch, as a guest who just lost the signal would.
test('offline on a first visit, a tap on a control dimmed by the connection toasts its reason', async ({
	world,
	browser
}) => {
	const ctx = await browser.newContext({
		baseURL: world.baseURL,
		serviceWorkers: 'block',
		viewport: { width: 390, height: 844 }
	});
	try {
		const sam = await ctx.newPage();
		const headers = { origin: world.baseURL };
		expect((await sam.request.post('/api/join', { data: joinData(world.code, 'Sam'), headers })).ok()).toBe(true);
		const made = await sam.request.post('/api/me/playlists', { data: { name: 'Road trip' }, headers });
		const { id } = ((await made.json()) as { data: { id: string } }).data;
		await sam.goto(`/playlists/${id}`);
		await expect(sam.getByRole('heading', { level: 1, name: 'Road trip' })).toBeVisible();
		await goOffline(sam);
		const del = sam.getByRole('button', { name: 'Delete playlist' });
		await expect(del).toHaveAttribute('aria-disabled', 'true', { timeout: 6_000 });
		await del.click({ force: true });
		await expect(toast(sam)).toContainText(en.state.conn.tapToast);
	} finally {
		await ctx.close();
	}
});

// #5757: offline before the reason chunk ever came (every fetch of it fails, as offline), a refused Add still says
// why. The socket never gets its snapshot, so there is no night to keep the Add under and the queue refuses it.
test('offline before the reason chunk lands, a refused tap still toasts why', async ({ world, browser }) => {
	const worker = await startFakeWorker(world);
	const ctx = await browser.newContext({
		baseURL: world.baseURL,
		serviceWorkers: 'block',
		viewport: { width: 390, height: 844 }
	});
	try {
		await busyRoom(world);
		const sam = await ctx.newPage();
		const headers = { origin: world.baseURL };
		expect((await sam.request.post('/api/join', { data: joinData(world.code, 'Sam'), headers })).ok()).toBe(true);
		let reasonFetches = 0;
		await ctx.route(
			(u) => u.pathname.startsWith('/_app/immutable/chunks/') && u.pathname.endsWith('.js'),
			async (route) => {
				const res = await route.fetch();
				const body = await res.text();
				// reason.ts's own chunk: the only one that exports REASON_GAP_MS.
				if (!body.includes('REASON_GAP_MS')) return route.fulfill({ response: res, body });
				reasonFetches++;
				return route.abort('internetdisconnected');
			}
		);
		await ctx.routeWebSocket(/\/ws/, (ws) => ws.close());
		await openDiscover(sam);
		await goOffline(sam);
		await add(sam);
		await expect(toast(sam)).toContainText(en.state.conn.tapToast);
		expect(reasonFetches, 'the reason chunk was never asked for').toBeGreaterThan(0);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});
