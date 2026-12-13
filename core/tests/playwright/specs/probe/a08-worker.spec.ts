// A-08 Worker detail (#2083) on a real build, with fake workers on a real core: a job turned off
// (and the last online worker's confirm), Forget with Undo, Rename, the offline state, the unknown id and who may reach
// it; then the models: a pick, its Reset and Undo, the phone's picker sheet, a refused model, and the slider's words.
// shortcut: the fake worker lists no stems in its catalogue, so "Not on this worker" is pinned by worker-models.test.ts;
// AT-11's parity runs in the parity project.
import type { Browser, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { setBigText } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';
import { splitDots } from '$lib/copy/sep';

const w = t.admin.worker;
const j = t.admin.jobs;
const SHOTS = process.env.ADMIN_SHOTS;
const PHONE = { width: 390, height: 844 };

async function admin(world: World, browser: Browser, viewport = PHONE): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	const page = await context.newPage();
	await world.becomeHost(page);
	return page;
}
const stems = (page: Page) => page.getByRole('switch', { name: j.let.stems });
const open = async (page: Page, id: string) => {
	await page.goto(`/admin/workers/${id}`);
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
};

test('A-08-AT-04: another online worker splits voices, so turning stems off asks nothing', async ({
	world,
	browser
}) => {
	const a = await startFakeWorker(world, { workerId: 'a08-a' });
	const b = await startFakeWorker(world, { workerId: 'a08-b' });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-a');
		await expect(stems(page)).toHaveAttribute('aria-checked', 'true');
		await stems(page).click();
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await expect(toast(page).getByText(w.toast.noLonger('a08-a', j.noun.stems))).toBeVisible();
		await expect(stems(page)).toHaveAttribute('aria-checked', 'false');
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a08-online-p390.png'), fullPage: true });
	} finally {
		await a.stop();
		await b.stop();
	}
});

test('A-08 #5155: a job turned off dims its card, and its rows still read at 4.5 : 1 (SC 1.4.3), at 390 and 1280', async ({
	world,
	browser
}) => {
	const a = await startFakeWorker(world, { workerId: 'a08-dim' });
	const b = await startFakeWorker(world, { workerId: 'a08-dim-b' });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-dim');
		await stems(page).click();
		await expect(stems(page)).toHaveAttribute('aria-checked', 'false');
		// Off without opacity: the card's edge goes dashed instead (#5174 review).
		const off = await page
			.locator('.setcard.dimmed')
			.evaluate((e) => [getComputedStyle(e).borderTopStyle, getComputedStyle(e.children[1]!).opacity]);
		expect.soft(off).toEqual(['dashed', '1']);
		// The Off switch's Undo toast, out of the frames, so they show the card.
		if (SHOTS) await page.addStyleTag({ content: '[data-region="toast-shown"] { display: none !important; }' });
		for (const size of [PHONE, { width: 1280, height: 800 }]) {
			await page.setViewportSize(size);
			const card = page.locator('.setcard.dimmed');
			await expect(card).toHaveCount(1);
			// The dimmed card beside the lit ones, for judging the look (#5174 review).
			if (SHOTS) {
				await card.evaluate((e) => e.scrollIntoView({ block: 'center' }));
				await page.screenshot({ path: join(SHOTS, `a08-dimmed-${size.width}.png`) });
			}
			const axe = await new AxeBuilder({ page }).include('.setcard.dimmed').withRules(['color-contrast']).analyze();
			expect
				.soft(
					axe.violations.flatMap((v) => v.nodes.map((n) => n.failureSummary)),
					`${size.width}`
				)
				.toEqual([]);
		}
	} finally {
		await a.stop();
		await b.stop();
	}
});

test('A-08-AT-03: the last online worker for stems asks first; Turn it off blocks the box; Undo turns it back on', async ({
	world,
	browser
}) => {
	const only = await startFakeWorker(world, { workerId: 'a08-only' });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-only');
		await stems(page).click();
		const confirm = page.getByRole('alertdialog');
		await expect(confirm).toContainText(w.lastOff.title);
		await expect(confirm).toContainText(w.lastOff.body('a08-only', t.admin.queue.jobs.stems));
		await confirm.getByRole('button', { name: w.lastOff.yes }).click();
		await expect(stems(page)).toHaveAttribute('aria-checked', 'false');
		const box = page.getByRole('navigation', { name: t.admin.shell.tabsLabel }).getByRole('link', { name: /^Box/ });
		await expect(box).toContainText(t.admin.shell.dot.cantMake);
		// A-06 says so too, while the Undo is still on the worker page.
		const home = await page.context().newPage();
		await home.goto('/admin');
		await expect(home.getByText(t.admin.home.needs.blocked.title(t.admin.queue.jobs.stems))).toBeVisible();
		await home.close();
		await page.getByRole('button', { name: t.admin.library.undo }).click();
		await expect(stems(page)).toHaveAttribute('aria-checked', 'true');
	} finally {
		await only.stop();
	}
});

test('A-08-AT-05, AT-08: an offline worker: the banner, Test disabled with its reason, Forget, and Undo brings it back', async ({
	world,
	browser
}) => {
	const gone = await startFakeWorker(world, { workerId: 'a08-gone' });
	await gone.stop();
	const page = await admin(world, browser);
	await open(page, 'a08-gone');
	// A string, not /^…/: a regex tests the raw textContent, which starts with the space between the icon and the line.
	const banner = page.getByRole('status').filter({ hasText: 'Offline since ' });
	await expect(banner).toBeVisible();
	const testButton = page.getByRole('button', { name: w.test });
	await expect(testButton).toBeDisabled();
	// AT-08: the reason, the banner's line, is linked to the button.
	await expect(testButton).toHaveAccessibleDescription(/^Offline since /);
	// #4319: with no catalogue the picker shows the current model alone, by its name, never its id.
	const aligner = page.locator('.setr', { hasText: j.aligner.label });
	await expect(aligner).toContainText(t.admin.log.aligners.HUBERT_ASR_LARGE!);
	await expect(aligner).not.toContainText('HUBERT_ASR_LARGE');
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a08-offline-p390.png'), fullPage: true });
	await page.getByRole('button', { name: w.forget }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: w.forgetConfirm.yes }).click();
	await expect(page).toHaveURL(/\/admin\/workers$/);
	await expect(page.locator('[data-worker="a08-gone"]')).toHaveCount(0);
	await expect(toast(page).getByText(w.toast.forgotten('a08-gone'))).toBeVisible();
	await page.getByRole('button', { name: t.admin.library.undo }).click();
	await expect(page.locator('[data-worker="a08-gone"]')).toHaveCount(1);
});

test('A-08-AT-06: Forget isn’t offered for an online worker, and DELETE on one is 409', async ({ world, browser }) => {
	const up = await startFakeWorker(world, { workerId: 'a08-up' });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-up');
		await expect(page.getByRole('button', { name: w.forget })).toHaveCount(0);
		expect((await page.request.delete('/api/admin/workers/a08-up')).status()).toBe(409);
	} finally {
		await up.stop();
	}
});

test('A-08 Rename: the sheet saves a new name, the id stays, and the toast says so', async ({ world, browser }) => {
	const up = await startFakeWorker(world, { workerId: 'a08-name' });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-name');
		// #4731: unnamed, the title is the id, so the id tag isn't drawn beside it; named, it is.
		const idTag = page.locator('.mono .tag', { hasText: 'a08-name' });
		await expect(idTag).toHaveCount(0);
		await page.getByRole('button', { name: w.rename }).click();
		const field = page.getByRole('textbox', { name: w.renameSheet.label });
		await field.fill('  Den PC  ');
		await page.getByRole('button', { name: w.renameSheet.save }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Den PC' })).toBeVisible();
		await expect(toast(page).getByText(w.toast.renamed('Den PC'))).toBeVisible();
		await expect(idTag).toBeVisible();
	} finally {
		await up.stop();
	}
});

test('A-08-AT-09: at 320 × 640 at 130 % Test this worker is in view; at 1280 × 800 so is the first toggle', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a08-view' });
	try {
		const small = await admin(world, browser, { width: 320, height: 640 });
		await open(small, 'a08-view');
		await setBigText(small, true);
		expect(await small.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
		const test1 = (await small.getByRole('link', { name: w.test }).boundingBox())!;
		expect(test1.y + test1.height).toBeLessThanOrEqual(640);
		const wide = await admin(world, browser, { width: 1280, height: 800 });
		await open(wide, 'a08-view');
		const first = (await wide.getByRole('switch', { name: j.let.fetch }).boundingBox())!;
		expect(first.y + first.height).toBeLessThanOrEqual(800);
		if (SHOTS) await wide.screenshot({ path: join(SHOTS, 'a08-online-l1280.png'), fullPage: true });
	} finally {
		await up.stop();
	}
});

test('A-08: an unknown id says so, and only an admin reaches the page or its writes', async ({ world, browser }) => {
	const page = await admin(world, browser);
	await page.goto('/admin/workers/nope');
	await expect(page.getByText(w.notFound)).toBeVisible();
	await expect(page.getByRole('link', { name: w.backToWorkers })).toHaveAttribute('href', '/admin/workers');

	const out = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await out.goto('/admin/workers/nope');
	await expect(out).toHaveURL(/\/admin\/sign-in\?next=/);
	const put = { data: { does: { stems: false } } };
	expect((await out.request.put('/api/admin/workers/nope/settings', put)).status()).toBe(401);
	// Rename and Forget's Undo are admin writes too.
	const rename = { data: { name: 'Taken' } };
	const restore = { data: { undo: 'not-a-token' } };
	expect((await out.request.patch('/api/admin/workers/nope', rename)).status()).toBe(401);
	expect((await out.request.post('/api/admin/workers/nope/restore', restore)).status()).toBe(401);
	const guest = await world.openPhone('Ana');
	await guest.goto('/admin/workers/nope');
	await expect(guest.getByText(w.notFound)).toHaveCount(0);
	expect((await guest.request.put('/api/admin/workers/nope/settings', put)).status()).toBe(403);
	expect((await guest.request.delete('/api/admin/workers/nope')).status()).toBe(403);
	expect((await guest.request.patch('/api/admin/workers/nope', rename)).status()).toBe(403);
	expect((await guest.request.post('/api/admin/workers/nope/restore', restore)).status()).toBe(403);
});

const stemRow = (page: Page) => page.getByRole('button', { name: new RegExp(`^${j.stemModel.label}`) });
/** The Changed line in view: ModelPicker draws it in both its phone and its laptop part, one hidden at each width. */
const changedLine = (page: Page) => page.getByText(j.line.changed).filter({ visible: true });
/** The toast's line is a DotLine (DL-BLD-78, #4111): its dots are `::before`s with empty alt text, so its text is the
 *  items run together. */
const toastSaying = (page: Page, text: string) =>
	page.locator('[data-sonner-toast]').filter({ hasText: splitDots(text).join('') });
async function pickStem(page: Page, label: string) {
	await stemRow(page).click();
	await page.getByRole('radio', { name: label }).click();
}

test('A-08-AT-01, AT-02: a stem model picked in the phone sheet saves, its Reset goes back, and Undo picks it again', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a08-model', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-model');
		await expect(changedLine(page)).toHaveCount(0);
		await pickStem(page, 'HT-Demucs 6-stem');
		await expect(toastSaying(page, w.toast.saved('a08-model', 'HT-Demucs 6-stem'))).toBeVisible();
		await expect(stemRow(page)).toContainText('HT-Demucs 6-stem');
		await expect(changedLine(page)).toBeVisible();
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a08-changed-p390.png'), fullPage: true });
		await page.getByRole('button', { name: j.line.reset, exact: true }).click();
		await expect(changedLine(page)).toHaveCount(0);
		await page.getByRole('button', { name: t.admin.library.undo }).click();
		await expect(changedLine(page)).toBeVisible();
		await expect(page.getByRole('button', { name: w.resetAll(1) })).toBeVisible();
	} finally {
		await up.stop();
	}
});

test('A-08-AT-01, BS-RoFormer: Undo after its Reset puts the engine back with the model', async ({
	world,
	browser
}) => {
	const caps = ['fetch:ytdlp', 'stems', 'stems:roformer', 'align'];
	const up = await startFakeWorker(world, { workerId: 'a08-rof', capabilities: caps });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-rof');
		await pickStem(page, 'BS-RoFormer');
		await expect(toastSaying(page, w.toast.saved('a08-rof', 'BS-RoFormer'))).toBeVisible();
		await page.getByRole('button', { name: j.line.reset, exact: true }).click();
		await expect(changedLine(page)).toHaveCount(0);
		await page.getByRole('button', { name: t.admin.library.undo }).click();
		await expect(changedLine(page)).toBeVisible();
		await expect(stemRow(page)).toContainText('BS-RoFormer');
	} finally {
		await up.stop();
	}
});

test('A-08-AT-07: a model the worker can’t run is refused (422): the row rolls back and says why', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a08-norof', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-norof');
		await pickStem(page, 'BS-RoFormer');
		await expect(toast(page).getByText(w.toast.loadFailed('a08-norof', 'BS-RoFormer'))).toBeVisible();
		await expect(stemRow(page)).not.toContainText('BS-RoFormer');
		await expect(changedLine(page)).toHaveCount(0);
	} finally {
		await up.stop();
	}
});

test('A-08-AT-10: the quality slider’s readout and its aria-valuetext say the same step and model', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a08-slide', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-slide');
		const thumb = page.getByRole('slider', { name: j.quality.label });
		await expect(thumb).toHaveCount(1);
		await expect(page.getByText(j.quality.label, { exact: true })).toHaveCount(1);
		const readout = page.locator('.qs output').first();
		const faster = j.quality.output(j.quality.faster, 'HT-Demucs');
		await expect(readout).toHaveText(faster);
		await expect(thumb).toHaveAttribute('aria-valuetext', faster);
		await thumb.focus();
		await page.keyboard.press('ArrowRight');
		const balanced = j.quality.output(j.quality.balanced, 'HT-Demucs FT');
		await expect(thumb).toHaveAttribute('aria-valuetext', balanced);
		await expect(readout).toHaveText(balanced);
	} finally {
		await up.stop();
	}
});

test('A-08-AT-07, the slider: a refused Better step puts the thumb back too', async ({ world, browser }) => {
	const up = await startFakeWorker(world, { workerId: 'a08-slideno', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-slideno');
		const thumb = page.getByRole('slider', { name: j.quality.label });
		await thumb.focus();
		await page.keyboard.press('End');
		await expect(toast(page).getByText(w.toast.loadFailed('a08-slideno', 'BS-RoFormer'))).toBeVisible();
		await expect(thumb).toHaveAttribute('aria-valuenow', '0');
		await expect(thumb).toHaveAttribute('aria-valuetext', j.quality.output(j.quality.faster, 'HT-Demucs'));
	} finally {
		await up.stop();
	}
});

test('A-08-AT-02: once overridden, the picker sheet has Reset to the default, and it goes back', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a08-sheet', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-sheet');
		await stemRow(page).click();
		await expect(page.getByRole('button', { name: j.resetDefault })).toHaveCount(0);
		await page.getByRole('radio', { name: 'HT-Demucs 6-stem' }).click();
		await expect(changedLine(page)).toBeVisible();
		await stemRow(page).click();
		await page.getByRole('button', { name: j.resetDefault }).click();
		await expect(changedLine(page)).toHaveCount(0);
	} finally {
		await up.stop();
	}
});

test('A-08 at 1280: the models are native selects, and a pick saves', async ({ world, browser }) => {
	const up = await startFakeWorker(world, { workerId: 'a08-wide', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const page = await admin(world, browser, { width: 1280, height: 800 });
		await open(page, 'a08-wide');
		await expect(stemRow(page)).toHaveCount(0);
		await page.getByRole('combobox', { name: j.stemModel.label }).selectOption('htdemucs_6s');
		await expect(toastSaying(page, w.toast.saved('a08-wide', 'HT-Demucs 6-stem'))).toBeVisible();
		await expect(changedLine(page)).toBeVisible();
	} finally {
		await up.stop();
	}
});

test('A-08 §5 Slow on CPU: Whisper medium on a CPU worker is tagged', async ({ world, browser }) => {
	const up = await startFakeWorker(world, { workerId: 'a08-cpu', capabilities: ['fetch:ytdlp', 'stems', 'align'] });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-cpu');
		const label = j.asr.label.replace(/[()]/g, '\\$&');
		const asr = page.getByRole('button', { name: new RegExp(`^${label}`) });
		await expect(asr).not.toContainText(j.slowCpu);
		await asr.click();
		await page.getByRole('radio', { name: 'medium' }).click();
		await expect(asr).toContainText(j.slowCpu);
	} finally {
		await up.stop();
	}
});

test('A-08: a catalogue that lands after the page opened fills the pickers without a reload', async ({
	world,
	browser
}) => {
	// The real worker lists its models seconds after its hello; a page opened in between offered only the current one.
	const up = await startFakeWorker(world, {
		workerId: 'a08-late',
		capabilities: ['fetch:ytdlp', 'stems', 'align'],
		catalogue: 'held'
	});
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-late');
		const label = j.asr.label.replace(/[()]/g, '\\$&');
		const asr = page.getByRole('button', { name: new RegExp(`^${label}`) });
		await asr.click();
		await expect(page.getByRole('dialog').getByRole('radio')).toHaveCount(1);
		await page.keyboard.press('Escape');
		up.sendCatalogue();
		await asr.click();
		await page.getByRole('radio', { name: 'large-v3' }).click();
		await expect(toastSaying(page, w.toast.saved('a08-late', 'large-v3'))).toBeVisible();
	} finally {
		await up.stop();
	}
});

test('A-08 §5 model missing, on the fixture box: Kitchen laptop says what it means, on the warn plate', async ({
	world,
	browser
}) => {
	const page = await admin(world, browser);
	await page.goto('/admin/workers/kitchen-laptop?state=missing');
	await expect(stemRow(page)).toContainText(j.missing);
	await expect(stemRow(page)).not.toContainText("Can't run its model");
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a08-missing-p390.png'), fullPage: true });
});

test('A-08 #4894.1: another worker opened from the box drawer shows its own settings, not the last one’s', async ({
	world,
	browser
}) => {
	const a = await startFakeWorker(world, { workerId: 'a08-dr-a' });
	const b = await startFakeWorker(world, { workerId: 'a08-dr-b' });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-dr-a');
		await stems(page).click();
		await expect(stems(page)).not.toBeChecked();
		await page.locator('[data-region="admin-pill"]').click();
		await page
			.locator('[data-region="box-drawer"]')
			.getByRole('link', { name: /a08-dr-b/ })
			.click();
		await expect(page.getByRole('heading', { level: 1, name: 'a08-dr-b' })).toBeVisible();
		await expect(stems(page)).toBeChecked();
	} finally {
		await a.stop();
		await b.stop();
	}
});

test('A-08 #4945: a write that lands after the drawer opened another worker is not drawn on that worker', async ({
	world,
	browser
}) => {
	const a = await startFakeWorker(world, { workerId: 'a08-un-a' });
	const b = await startFakeWorker(world, { workerId: 'a08-un-b' });
	try {
		const page = await admin(world, browser);
		await open(page, 'a08-un-a');
		// a08-un-a's Turn off is held on the wire until a08-un-b is on screen.
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		await page.route('**/api/admin/workers/a08-un-a/settings', async (route) => {
			if (route.request().method() === 'PUT') await held;
			await route.continue();
		});
		await stems(page).click();
		await page.locator('[data-region="admin-pill"]').click();
		await page
			.locator('[data-region="box-drawer"]')
			.getByRole('link', { name: /a08-un-b/ })
			.click();
		await expect(page.getByRole('heading', { level: 1, name: 'a08-un-b' })).toBeVisible();
		await expect(stems(page)).toBeChecked();
		const landed = page.waitForResponse(
			(r) => r.url().includes('/a08-un-a/settings') && r.request().method() === 'PUT'
		);
		release();
		expect((await landed).ok()).toBe(true);
		// A frame for the answer to be drawn; a retrying assertion would pass before it.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		expect(await stems(page).getAttribute('aria-checked')).toBe('true');
	} finally {
		await a.stop();
		await b.stop();
	}
});

test('A-08 #4894.2: a failed settings or jobs read says so in its place, and Try again reads it', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a08-fail' });
	try {
		const page = await admin(world, browser);
		await page.route(/\/api\/admin\/workers\/a08-fail\/(settings|jobs)/, (r) =>
			r.fulfill({ status: 500, json: { error: 'boom' } })
		);
		await open(page, 'a08-fail');
		const failed = page.getByRole('alert').filter({ hasText: w.loadFailed });
		await expect(failed).toHaveCount(2);
		await expect(page.getByText(w.jobs.none)).toHaveCount(0);
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a08-load-failed-p390.png'), fullPage: true });
		await page.unrouteAll();
		// Each region's Try again reads only its own, and its alert goes once that read lands.
		for (const left of [1, 0]) {
			await failed.first().getByRole('button', { name: w.retry }).click();
			await expect(failed).toHaveCount(left);
		}
		await expect(stems(page)).toBeChecked();
		await expect(page.getByText(w.jobs.none)).toBeVisible();
	} finally {
		await up.stop();
	}
});

test('A-08 #4894.3: another admin’s change to the worker reaches an open page', async ({ world, browser }) => {
	const a = await startFakeWorker(world, { workerId: 'a08-two' });
	const b = await startFakeWorker(world, { workerId: 'a08-two-b' });
	try {
		const one = await admin(world, browser);
		const two = await admin(world, browser);
		await open(one, 'a08-two');
		await open(two, 'a08-two');
		await expect(stems(two)).toBeChecked();
		await stems(one).click();
		await expect(stems(one)).not.toBeChecked();
		await expect(stems(two)).not.toBeChecked({ timeout: 10_000 });
	} finally {
		await a.stop();
		await b.stop();
	}
});

test('A-08 #4894.4: offline, Rename’s Save and the Forget confirm wait, and nothing is sent', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a08-off' });
	const page = await admin(world, browser);
	await open(page, 'a08-off');
	await up.stop();
	await expect(page.getByRole('button', { name: w.forget })).toBeVisible({ timeout: 15_000 });
	const sent: string[] = [];
	page.on('request', (r) => r.method() !== 'GET' && sent.push(`${r.method()} ${r.url()}`));

	await page.getByRole('button', { name: w.rename }).click();
	await page.getByRole('textbox', { name: w.renameSheet.label }).fill('Den PC');
	await page.context().setOffline(true);
	await expect(
		page.locator('[data-region="admin-conn-banner"]').getByText(t.admin.conn.title, { exact: true })
	).toBeVisible({
		timeout: 10_000
	});
	await expect(page.getByRole('button', { name: w.renameSheet.save })).toBeDisabled();
	await page.getByRole('textbox', { name: w.renameSheet.label }).press('Enter');
	await page.keyboard.press('Escape');

	await page.context().setOffline(false);
	await expect(page.getByRole('button', { name: w.forget })).toBeEnabled({ timeout: 10_000 });
	await page.getByRole('button', { name: w.forget }).click();
	const confirm = page.getByRole('alertdialog');
	await expect(confirm).toBeVisible();
	await page.context().setOffline(true);
	await expect(confirm.getByRole('button', { name: w.forgetConfirm.yes })).toBeDisabled({ timeout: 10_000 });
	await page.context().setOffline(false);
	expect(sent).toEqual([]);
});

test.describe('on a box without the preview (ENC-ADMA-090)', () => {
	test.use({ coreEnv: {} });
	test('A-08 is live: the admin gets the page, an unknown worker included', async ({ world, browser }) => {
		const page = await admin(world, browser);
		expect((await page.goto('/admin/workers/nope'))?.status()).toBe(200);
		await expect(page.locator('[data-region="admin-shell"]')).toHaveCount(1);
	});
});
