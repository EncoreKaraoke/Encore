// ENC-ROOM-412 (C-12), ENC-NGSET-006 (settings-crates, -crates-new): Crates at /room/crates on a real build, previewed
// (DL-BLD-58), in a real room where the crates are made through the API. One flat row a crate, then the dashed New
// crate row, which opens in place to Name and Make (AT-SET-18).
// shortcut: no fixtures run in this build, so AT-04's parity and AT-05's `?at=theo` values (party.js's four crates)
// land with the fixture-backed probes. AT-12 (a tile's press with reduced motion) went with the tiles.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toastSaying } from '../../world/toast';
import { expectQuality, watchQuality } from '../../../parity/quality';
import { en } from '$lib/copy/en';

const PAGE = '[data-screen="C-12"]';
const k = en.room.crates;
const rows = (page: Page) => page.locator(`${PAGE} [data-region="crate-rows"] [data-crate]`);
const newCrate = (page: Page) =>
	page.locator(`${PAGE} [data-region="new-crate"]`).getByRole('button', { name: k.newCrate });
const starters = (page: Page) => page.locator(`${PAGE} [data-region="crate-starters"]`).getByRole('button');

/** Every toast this page shows, kept by the test: the push to C-13 that follows a starter leaves before a locator
 *  could read it. */
async function recordToasts(page: Page): Promise<string[]> {
	const seen: string[] = [];
	await page.exposeFunction('__encToast', (s: string) => void seen.push(s));
	await page.evaluate(() => {
		const report = (window as unknown as { __encToast: (s: string) => void }).__encToast;
		new MutationObserver(() => {
			for (const el of document.querySelectorAll('[data-sonner-toast]')) report(el.textContent ?? '');
		}).observe(document.body, { childList: true, subtree: true, characterData: true });
	});
	return seen;
}

async function openCrates(page: Page): Promise<void> {
	await page.goto('/room/crates');
	await expect(page.getByRole('heading', { level: 1, name: 'Crates' })).toBeVisible();
	await expect(newCrate(page)).toBeVisible();
}
async function makeCrate(page: Page, name: string, songIds: string[] = []): Promise<string> {
	const made = await page.request.post('/api/room/crates', { data: { name } });
	expect(made.ok(), name).toBe(true);
	const id = ((await made.json()) as { data: { id: string } }).data.id;
	if (songIds.length) {
		const items = await page.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } });
		expect(items.ok(), name).toBe(true);
	}
	return id;
}
/** Sam joined with three made songs, Belters of all three and an empty Duets. */
async function twoCrates(world: World) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	const lib = (await sam.request.get('/api/library').then((r) => r.json())) as { library: { id: string }[] };
	const ids = {
		belters: await makeCrate(
			sam,
			'Belters',
			lib.library.map((m) => m.id)
		),
		duets: ''
	};
	ids.duets = await makeCrate(sam, 'Duets');
	return { worker, sam, ids };
}

test.describe('previewed', () => {
	test('C-12 §5, AT-05, AT-11: the rows in order with their values; featuring moves one first; Tab visits rows then New crate; Enter opens; Back focuses its row', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, sam, ids } = await twoCrates(world);
		try {
			await sam.setViewportSize({ width: 390, height: 844 });
			// C-01 › The party › Crates.
			await sam.goto('/room');
			await sam
				.getByRole('link', { name: /^Crates/ })
				.first()
				.click();
			await expect(sam).toHaveURL(/\/room\/crates$/);
			await expect(rows(sam)).toHaveCount(2);
			await expect(rows(sam).nth(0)).toContainText('Belters');
			await expect(rows(sam).nth(0)).toContainText('3');
			await expect(rows(sam).nth(0)).not.toContainText('·');
			await expect(rows(sam).nth(1)).toContainText('Duets');
			await expect(rows(sam).nth(1)).toContainText('0');

			// H-10's feature (D-09): room.patch { featuredCrateId } moves Duets first with "Featured · 3". It needs 3
			// ready songs first (#4931).
			const songIds = (
				(await sam.request.get('/api/library').then((r) => r.json())) as { library: { id: string }[] }
			).library.map((m) => m.id);
			const add = { op: 'add-many', songIds };
			expect((await sam.request.put(`/api/room/crates/${ids.duets}/items`, { data: add })).ok()).toBe(true);
			expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.duets } })).ok()).toBe(true);
			await expect(rows(sam).nth(0)).toContainText('Duets');
			await expect(rows(sam).nth(0)).toContainText('Featured · 3');
			await expect(rows(sam).nth(1)).toContainText('Belters');

			// AT-11: Tab from the h1 visits the rows in visual order, then New crate; Enter opens.
			await sam.getByRole('heading', { level: 1, name: 'Crates' }).focus();
			const order: string[] = [];
			for (let i = 0; i < 3; i++) {
				await sam.keyboard.press('Tab');
				order.push(await sam.evaluate(() => (document.activeElement as HTMLElement).innerText.split('\n')[0]!.trim()));
			}
			expect(order).toEqual(['Duets', 'Belters', 'New crate']);
			await sam.keyboard.press('Shift+Tab');
			await sam.keyboard.press('Enter');
			await expect(sam).toHaveURL(new RegExp(`/room/crates/${ids.belters}$`));
			// §6: Back focuses that crate's row.
			await sam.goBack();
			await expect(sam).toHaveURL(/\/room\/crates$/);
			await expect(rows(sam).filter({ hasText: 'Belters' }).getByRole('link')).toBeFocused();
		} finally {
			await worker.stop();
		}
	});

	test('C-12-AT-06: an empty room shows the starters; Belters POSTs { name }, toasts and opens its crate; Back shows its row', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 390, height: 844 });
		await openCrates(sam);
		await expect(sam.locator(`${PAGE} [data-region="crate-starters"] h3`)).toHaveText('Start from a starter');
		await expect(starters(sam)).toHaveText(['Belters', 'Duets', 'Warm-up', 'Last call']);
		const toasts = await recordToasts(sam);
		const post = sam.waitForRequest((r) => r.url().endsWith('/api/room/crates') && r.method() === 'POST');
		await starters(sam).filter({ hasText: 'Belters' }).click();
		expect((await post).postDataJSON()).toEqual({ name: 'Belters' });
		await expect(sam).toHaveURL(/\/room\/crates\/[^/]+$/);
		await expect.poll(() => toasts.some((s) => s.includes('Made Belters. Add songs next.'))).toBe(true);
		await sam.goBack();
		await expect(rows(sam)).toHaveCount(1);
		await expect(rows(sam).first()).toContainText('Belters');
		await expect(sam.locator(`${PAGE} [data-region="crate-starters"]`)).toHaveCount(0);
	});

	test('AT-SET-18: New crate opens in its row; a name and Make POST once on a double tap and list it in place; Esc puts the row back', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 390, height: 844 });
		await makeCrate(sam, 'Duets');
		await openCrates(sam);
		await expect(rows(sam)).toHaveCount(1);
		const posts: unknown[] = [];
		sam.on('request', (r) => {
			if (r.url().endsWith('/api/room/crates') && r.method() === 'POST') posts.push(r.postDataJSON());
		});
		const region = sam.locator(`${PAGE} [data-region="new-crate"]`);

		// Esc first: the row goes back with nothing made, and focus on it.
		await newCrate(sam).click();
		const field = region.getByRole('textbox', { name: en.playlist.name.label });
		await expect(field).toBeFocused();
		await expect(field).toHaveAttribute('placeholder', k.namePlaceholder);
		await sam.keyboard.press('Escape');
		await expect(newCrate(sam)).toBeFocused();

		await newCrate(sam).click();
		await field.fill('Power ballads');
		await region.getByRole('button', { name: k.make }).dblclick();
		await expect(rows(sam)).toHaveCount(2);
		await expect(rows(sam).nth(1)).toContainText('Power ballads');
		await expect(rows(sam).nth(1)).toContainText('0');
		// Made in place: still Crates, the row closed again, and one POST.
		await expect(sam).toHaveURL(/\/room\/crates$/);
		await expect(newCrate(sam)).toBeVisible();
		expect(posts).toEqual([{ name: 'Power ballads' }]);
		// A second phone's list has it too (the room's `cratesRev`).
		const alex = await world.openPhone('Alex');
		await openCrates(alex);
		await expect(rows(alex).filter({ hasText: 'Power ballads' })).toHaveCount(1);
	});

	test('AT-SET-18: a refused Make keeps the row open with the name, and says why', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openCrates(sam);
		await sam.route('**/api/room/crates', (r) =>
			r.request().method() === 'POST'
				? r.fulfill({ status: 500, json: { ok: false, code: 'internal' } })
				: r.continue()
		);
		await newCrate(sam).click();
		const region = sam.locator(`${PAGE} [data-region="new-crate"]`);
		await region.getByRole('textbox').fill('Power ballads');
		await region.getByRole('button', { name: k.make }).click();
		await expect(toastSaying(sam, en.state.couldntSave)).toBeVisible();
		await expect(region.getByRole('textbox')).toHaveValue('Power ballads');
		await expect(rows(sam)).toHaveCount(0);
	});

	test('C-12-AT-08, AT-09: locked, the C-24 plate shows, New crate is off and the rows still open; offline, New crate and the chips are off', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		const id = await makeCrate(alex, 'Belters');
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['crates'], all: false } })).ok()).toBe(
			true
		);
		const sam = await world.openPhone('Sam');
		await openCrates(sam);
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toContainText('Alex is the host');
		await expect(newCrate(sam)).toBeDisabled();
		await rows(sam).first().getByRole('link').click();
		await expect(sam).toHaveURL(new RegExp(`/room/crates/${id}$`));

		// AT-09 on the host's own phone, where nothing is locked: offline turns New crate off.
		await openCrates(alex);
		await expect(newCrate(alex)).toBeEnabled();
		await alex.context().setOffline(true);
		await expect(newCrate(alex)).toBeDisabled();
		await alex.context().setOffline(false);
		await expect(newCrate(alex)).toBeEnabled();
	});

	test('C-12 §7: two loads overlap; the older answer, arriving last, never paints over the newer one', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		// The first list is slow and stale (no crates); every later one is the server's own.
		let first = true;
		await sam.route('**/api/room/crates?all=1', async (r) => {
			if (!first) return r.continue();
			first = false;
			await new Promise((res) => setTimeout(res, 1_500));
			await r.fulfill({ json: { ok: true, data: [] } });
		});
		await sam.goto('/room/crates');
		await expect(sam.getByRole('heading', { level: 1, name: 'Crates' })).toBeVisible();
		// A crate made meanwhile bumps `cratesRev`, so the page loads again and gets it before the stale answer lands.
		await makeCrate(sam, 'Belters');
		await expect(rows(sam)).toHaveCount(1);
		await sam.waitForTimeout(2_000);
		await expect(rows(sam)).toHaveCount(1);
		await expect(sam.locator(`${PAGE} [data-region="crate-starters"]`)).toHaveCount(0);
	});

	test('C-12-AT-10: with the list 1 s late, the row skeletons show after 300 ms and none before', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.route('**/api/room/crates?all=1', async (r) => {
			await new Promise((res) => setTimeout(res, 1_000));
			await r.continue();
		});
		// Timed in the page (#5450): `goto` returns at the load event, which on a slow runner can come after the
		// skeleton's whole window, so a wait started there may never see it. The 300 ms run from the page's mount.
		await sam.addInitScript(() => {
			const w = window as unknown as { __pageAt?: number; __skeletonAt?: number };
			new MutationObserver(() => {
				const now = performance.now();
				if (w.__pageAt === undefined && document.querySelector('[data-screen="C-12"] h1')) w.__pageAt = now;
				if (w.__skeletonAt === undefined && document.querySelector('[data-screen="C-12"] [data-loading="rows"]'))
					w.__skeletonAt = now;
			}).observe(document, { childList: true, subtree: true });
		});
		await sam.goto('/room/crates');
		const skeleton = sam.locator(`${PAGE} [data-loading="rows"]`);
		await expect(sam.getByRole('heading', { level: 1, name: 'Crates' })).toBeVisible();
		await expect(skeleton).toHaveCount(0, { timeout: 3_000 });
		await expect(newCrate(sam)).toBeVisible();
		const t = await sam.evaluate(() => {
			const w = window as unknown as { __pageAt?: number; __skeletonAt?: number };
			const at = w.__skeletonAt ?? null;
			const list = performance
				.getEntriesByType('resource')
				.filter((e) => e.name.includes('/api/room/crates?all=1') && at !== null && e.startTime <= at)
				.at(-1) as PerformanceResourceTiming | undefined;
			return { page: w.__pageAt ?? null, at, end: list?.responseEnd ?? null };
		});
		expect(t.page, 'the page mounted').not.toBeNull();
		expect(t.at, 'the skeleton showed').not.toBeNull();
		expect(t.end, 'the list request it waited on').not.toBeNull();
		// None before 300 ms of the page waiting, and shown while the list was still on its way.
		expect(t.at! - t.page!).toBeGreaterThanOrEqual(300);
		expect(t.at!).toBeLessThan(t.end!);
	});

	test('C-12-AT-01, AT-02: quality at 320/390/768/1280, the New crate row open too; at 320 the first row is in view', async ({
		world
	}, testInfo) => {
		test.setTimeout(240_000);
		const { worker, sam } = await twoCrates(world);
		try {
			await watchQuality(sam);
			for (const width of [320, 390, 768, 1280]) {
				await sam.setViewportSize({ width, height: width < 768 ? 700 : 900 });
				await openCrates(sam);
				await expect(rows(sam)).toHaveCount(2);
				await sam.screenshot({ path: testInfo.outputPath(`c12-${width}.png`) });
				// The wide nav's wordmark names the app at 1024 and up, as on the other wide pages.
				const opts = {
					surface: width >= 768 ? 'wide' : 'phone',
					skip: ['focus'] as const,
					...(width >= 1024 ? { encoreAllowed: ['Encore'] } : {})
				} as const;
				await expectQuality(sam, opts);
				for (const row of await rows(sam).all())
					expect((await row.boundingBox())!.height, `${width}`).toBeGreaterThanOrEqual(44);
				expect((await newCrate(sam).boundingBox())!.height).toBeGreaterThanOrEqual(44);
				if (width === 320) {
					const box = (await rows(sam).first().boundingBox())!;
					expect(box.y + box.height).toBeLessThanOrEqual(700);
				}
				await newCrate(sam).click();
				await sam.locator(`${PAGE} [data-region="new-crate"] input`).fill('Power ballads');
				await sam.screenshot({ path: testInfo.outputPath(`c12-new-${width}.png`) });
				await expectQuality(sam, opts);
			}
		} finally {
			await worker.stop();
		}
	});
});
