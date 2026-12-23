// A-24 Song making log (#2100) on a real build. Most of it reads the prototype's job log through
// the fixture door (a fixture build, ENCORE_FIXTURES=1 and ENCORE_FIXTURE_JOBS=1, a loopback caller and an admin
// session); Re-make runs on a real core, against a song a fake worker made.
// shortcut: AT-09 runs in the parity project.
import type { Browser, Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { t } from '$lib/copy/en-admin';
import { dots } from '$lib/copy/sep';

const FIXTURE_JOBS = { ENCORE_FIXTURES: '1', ENCORE_FIXTURE_JOBS: '1' };
test.use({ coreEnv: FIXTURE_JOBS });

const l = t.admin.log;
const SHOTS = process.env.ADMIN_SHOTS;
const PHONE = { width: 390, height: 844 };
const SMALL = { width: 320, height: 640 };
const LAPTOP = { width: 1280, height: 800 };

// A thrown render (a duplicate key) leaves half of one layout over the other and every locator still finds something.
let pageErrors: string[] = [];
test.beforeEach(() => void (pageErrors = []));
test.afterEach(() => expect(pageErrors, 'errors on the page').toEqual([]));

async function admin(world: World, browser: Browser, viewport = LAPTOP): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	const page = await context.newPage();
	page.on('pageerror', (e) => pageErrors.push(e.stack ?? e.message));
	await world.becomeHost(page);
	return page;
}
const runs = (page: Page) => page.locator('section.run');
const remake = (page: Page) => page.getByRole('button', { name: t.admin.metrics.fails.remake });
const more = t.admin.parts.errorLine.more;

test("A-24-AT-01: Bohemian Rhapsody couldn't be made: out of memory on Stage GPU, then hung twice", async ({
	world,
	browser
}) => {
	const page = await admin(world, browser);
	await page.goto('/admin/metrics/bohemian');
	await expect(page.locator('[data-part="cant"]')).toContainText(l.cant.title);
	// #3872: the banner names the last failed try, the Kitchen laptop hang, not the out-of-memory before it.
	await expect(page.locator('[data-part="cant"] p')).toHaveText(
		'Split the voice on Kitchen laptop: stopped: no progress for 10 min · nobody was waiting'
	);
	const newest = runs(page).first();
	// Under the "Couldn't be made" banner the run carries no "Not ready" tag too (#3712).
	await expect(newest.locator('header')).not.toContainText(l.run.notReady);
	const stems = newest.locator('tbody.att').filter({ hasText: t.admin.jobs.name.stems });
	await expect(stems).toHaveCount(3);
	await expect(stems.nth(0)).toContainText('Stage GPU');
	await expect(stems.nth(0).locator('code')).toContainText('CUDA out of memory');
	for (const i of [1, 2]) await expect(stems.nth(i).locator('code')).toContainText('Stopped: no progress');
	await expect(stems.nth(2)).toContainText(l.try(3).trim());
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a24-log-l1280.png'), fullPage: true });
});

test("A-24-AT-02: at late, Livin' on a Prayer's banner is the lean fail line for Kai, the words A-06 says too", async ({
	world,
	browser
}) => {
	const line = 'Split the voice on Kitchen laptop: stopped: no progress for 10 min · Kai kept their spot';
	const page = await admin(world, browser);
	await page.goto('/admin/metrics/livin-prayer?at=late');
	await expect(page.locator('[data-part="cant"] p')).toHaveText([line]);
	await page.goto('/admin?at=late');
	await expect(page.getByText(line)).toBeVisible();
});

test('A-24-AT-03, AT-04, AT-08: at 320 each attempt is a card, the error two lines with a tap, Re-make in view', async ({
	world,
	browser
}) => {
	const page = await admin(world, browser, SMALL);
	await page.goto('/admin/metrics/bohemian');
	await expect(remake(page)).toBeInViewport();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

	const oom = runs(page).first().locator('tbody.att').filter({ hasText: 'CUDA out of memory' });
	const code = oom.locator('code').first();
	const box = (await code.boundingBox())!;
	const card = (await oom.boundingBox())!;
	expect(box.width, 'the error is full width').toBeGreaterThanOrEqual(card.width - 2);
	const lines = await code.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight || '1'));
	expect(lines).toBeLessThanOrEqual(2.05);
	const waited = (await oom.locator('td.n').nth(0).boundingBox())!;
	const took = (await oom.locator('td.n').nth(1).boundingBox())!;
	expect(Math.abs(waited.y - took.y), 'Waited and Took side by side').toBeLessThanOrEqual(1);
	expect(took.x).toBeGreaterThan(waited.x);
	// No word box narrower than 4 em that wraps to 3 lines or more.
	const squeezed = await page.evaluate(
		() =>
			[...document.querySelectorAll('tbody.att td, tbody.att th')].filter((el) => {
				const s = getComputedStyle(el);
				const em = parseFloat(s.fontSize);
				const lh = parseFloat(s.lineHeight) || em * 1.2;
				const r = el.getBoundingClientRect();
				return r.width > 0 && r.width < 4 * em && r.height >= 3 * lh;
			}).length
	);
	expect(squeezed).toBe(0);

	const tap = oom.getByRole('button', { name: more });
	await expect(tap).toHaveAttribute('aria-expanded', 'false');
	await tap.click();
	const less = oom.getByRole('button', { name: t.admin.parts.errorLine.less });
	await expect(less).toHaveAttribute('aria-expanded', 'true');
	await less.click();
	await expect(oom.getByRole('button', { name: more })).toBeVisible();

	// AT-04: on a laptop the short hung line isn't cut, so it has no tap.
	await page.setViewportSize(LAPTOP);
	const hung = runs(page).first().locator('tbody.att').filter({ hasText: 'Stopped: no progress' }).first();
	await expect(hung.locator('code')).toBeVisible();
	await expect(hung.getByRole('button', { name: more })).toHaveCount(0);
});

test('A-24-AT-03: the phone frame at 390', async ({ world, browser }) => {
	const page = await admin(world, browser, PHONE);
	await page.goto('/admin/metrics/bohemian');
	await expect(runs(page).first()).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a24-log-p390.png'), fullPage: true });
});

test("A-24: the worker cell's second line groups each engine's settings and marks what was set by hand", async ({
	world,
	browser
}) => {
	const page = await admin(world, browser, SMALL);
	await page.goto('/admin/metrics/bohemian');
	const s = l.set;
	const oom = runs(page).first().locator('tbody.att').filter({ hasText: 'CUDA out of memory' });
	// Stage GPU picked everything, so nothing is marked; a stems step shows demucs's settings, not whisper's.
	await expect(oom.locator('.set')).toHaveText(s.demucs([s.jobs(1), s.keptLoaded].join(', ')));
	// A download at one job at once has no second line.
	const download = runs(page).first().locator('tbody.att').filter({ hasText: t.admin.jobs.name.fetch });
	await expect(download.locator('.set')).toHaveCount(0);
});

// The longest line is a lyrics step's: the kitchen laptop's, which skipped its warm-up and whose whisper batch was set
// by hand.
for (const [name, viewport] of [
	['p320', SMALL],
	['p390', PHONE]
] as const) {
	test(`A-24: a lyrics step's settings line at ${name}`, async ({ world, browser }) => {
		const page = await admin(world, browser, viewport);
		await page.goto('/admin/metrics/girls-fun');
		const s = l.set;
		const lyrics = runs(page).first().locator('tbody.att').filter({ hasText: t.admin.jobs.name.align });
		await expect(lyrics.locator('.set')).toHaveText(
			dots(s.noWarmup, s.vad(s.threads(4)), s.whisper(['int8', s.threads(4), s.byHand(s.batch(4))].join(', ')))
		);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		if (SHOTS) await page.screenshot({ path: join(SHOTS, `a24-lyrics-${name}.png`), fullPage: true });
	});
}

test('A-24-AT-06: an unknown song is S-03, with the way back', async ({ world, browser }) => {
	const page = await admin(world, browser);
	await page.goto('/admin/metrics/nope');
	await expect(page.getByRole('heading', { level: 1, name: t.admin.common.notFound })).toBeVisible();
	await expect(page.getByText(l.gone)).toBeVisible();
	await page.getByRole('link', { name: l.backTo }).click();
	await expect(page).toHaveURL(/\/admin\/metrics$/);
});

test('A-24: while the log loads, the focused heading names the screen', async ({ world, browser }) => {
	const page = await admin(world, browser);
	let release = () => {};
	const held = new Promise<void>((r) => (release = r));
	await page.route('**/api/admin/metrics/songs/**', async (route) => {
		await held;
		await route.continue();
	});
	await page.goto('/admin/metrics/bohemian');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(l.loading);
	release();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bohemian Rhapsody');
});

test('A-24-AT-07: a model id breaks only at its underscores', async ({ world, browser }) => {
	const page = await admin(world, browser);
	// A song the log timed (each with HuBERT large), from the CSV; its columns before `error` hold no commas.
	const [head, ...rows] = (await (await page.request.get('/api/admin/metrics.csv?days=30')).text())
		.trim()
		.split('\r\n')
		.map((r) => r.split(','));
	const col = (name: string) => head!.indexOf(name);
	const made = rows.find((r) => r[col('jobType')] === 'align' && r[col('outcome')] === 'ready');
	expect(made, 'a timed song in the log').toBeTruthy();
	await page.goto(`/admin/metrics/${made![col('mediaId')]}`);
	const id = page.locator('tbody.att td code').filter({ hasText: 'HUBERT_ASR_LARGE' }).first();
	await expect(id).toBeVisible();
	// Without Svelte's empty comment anchors.
	expect((await id.innerHTML()).replaceAll('<!---->', '')).toBe('HUBERT_<wbr>ASR_<wbr>LARGE');
});

test('A-24: a song made before the job log says so', async ({ world, browser }) => {
	const page = await admin(world, browser);
	await page.goto('/admin/metrics/bohemian?state=nolog');
	await expect(page.getByText(l.noLog)).toBeVisible();
	await expect(runs(page)).toHaveCount(0);
});

test('A-24: only an admin reaches the page or its log', async ({ world, browser }) => {
	const out = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await out.goto('/admin/metrics/bohemian');
	await expect(out).toHaveURL(/\/admin\/sign-in\?next=/);
	expect((await out.request.get('/api/admin/metrics/songs/bohemian')).status()).toBe(401);
	const guest = await world.openPhone('Ana');
	expect((await guest.request.get('/api/admin/metrics/songs/bohemian')).status()).toBe(403);
	await guest.goto('/admin/metrics/bohemian');
	await expect(guest.getByRole('heading', { level: 1, name: 'Bohemian Rhapsody' })).toHaveCount(0);
});

test.describe('on a real core, with a song a worker made', () => {
	test.use({ coreEnv: {} });

	test('A-24-AT-05: Re-make says Queued, and a Being made run appears', async ({ world, browser }) => {
		const maker = await startFakeWorker(world);
		const phone = await world.openPhone('Theo');
		const title = await readySong(world, phone, 'caroline');
		await maker.stop();
		const id = (await world.awaitDemoTrack('caroline')).id;
		const page = await admin(world, browser);
		await page.goto(`/admin/metrics/${id}`);
		await expect(runs(page).first().locator('header')).toContainText(/Ready in/);
		await remake(page).click();
		await expect(page.getByRole('button', { name: t.admin.metrics.fails.queued })).toBeDisabled();
		await expect(toast(page).getByText(t.admin.metrics.fails.toast(title))).toBeVisible();
		await expect(runs(page).first().locator('header')).toContainText(l.run.making);
		await expect(page.locator('[data-part="now"]')).toBeVisible();
	});

	test('A-24 #4903: Re-make after a run that gave up adds a Being made run; the failed one is not it', async ({
		world,
		browser
	}) => {
		const maker = await startFakeWorker(world);
		const phone = await world.openPhone('Theo');
		await readySong(world, phone, 'caroline');
		await maker.stop();
		const id = (await world.awaitDemoTrack('caroline')).id;
		const page = await admin(world, browser);
		// The log as it reads after a later run gave up (out of memory, then hung): the real run, then that one.
		await page.route(new RegExp(`/api/admin/metrics/songs/${id}$`), async (route) => {
			const res = await route.fetch();
			const body = (await res.json()) as {
				data: { attempts: { id: string; processingId: string; enqueuedAt: string; finishedAt: string }[] };
			};
			const base = body.data.attempts.at(-1)!;
			const later = (min: number) => new Date(Date.parse(base.finishedAt) + min * 60_000).toISOString();
			const tried = (n: number, outcome: string, error: string) => ({
				...base,
				id: `gave-up-${n}`,
				jobId: `gave-up-${n}`,
				processingId: 'gave-up',
				jobType: 'stems',
				kind: 'stems',
				attempt: n,
				enqueuedAt: later(n * 2),
				finishedAt: later(n * 2 + 1),
				outcome,
				error
			});
			body.data.attempts.push(tried(1, 'retried', 'CUDA out of memory'), tried(2, 'failed', 'hung'));
			await route.fulfill({ response: res, json: body });
		});
		await page.goto(`/admin/metrics/${id}`);
		await expect(runs(page)).toHaveCount(2);
		await remake(page).click();
		await expect(page.getByRole('button', { name: t.admin.metrics.fails.queued })).toBeDisabled();
		// A new run, numbered after the two, says Being made; the run that gave up doesn't.
		await expect(runs(page)).toHaveCount(3);
		await expect(runs(page).first().locator('header')).toContainText(l.run.making);
		await expect(runs(page).nth(1).locator('header')).not.toContainText(l.run.making);
	});

	test('#6071: Better stems on a ready song reads as Better stems, and its Library row is not Being made', async ({
		world,
		browser
	}) => {
		const page = await admin(world, browser);
		const id = (await world.awaitDemoTrack('caroline')).id;
		await page.goto('/admin/library');
		const row = page.locator(`[data-song="${id}"]`);
		await expect(row).toContainText(t.admin.songFix.state.prep);
		// A worker that can run the default upgrade: it makes the song, then holds Better stems open.
		const maker = await startFakeWorker(world, {
			capabilities: ['fetch:ytdlp', 'stems', 'stems:melband', 'align'],
			hang: 'stems-upgrade'
		});
		try {
			await readySong(world, await world.openPhone('Theo'), 'caroline');
			await maker.awaitAssign({ jobType: 'stems-upgrade', mediaId: id });
			// A ready row wears no state tag: neither the unmade one it started with nor any queued one.
			const s = t.admin.songFix.state;
			await expect(row).not.toContainText(new RegExp(`${s.prep}|${s.held}|${s.waiting}|${s.making}`), {
				timeout: 15_000
			});
			await page.goto(`/admin/metrics/${id}`);
			await expect(runs(page).first().locator('header')).toContainText(t.admin.jobs.name['stems-upgrade']);
			await expect(runs(page).locator('header').getByText(l.run.making)).toHaveCount(0);
		} finally {
			await maker.stop();
		}
	});
});

test.describe('on a box without the preview (ENC-ADMA-090)', () => {
	test.use({ coreEnv: {} });
	test('A-24 is live: the admin gets the page', async ({ world, browser }) => {
		const page = await admin(world, browser);
		expect((await page.goto('/admin/metrics/bohemian'))?.status()).toBe(200);
	});
});
