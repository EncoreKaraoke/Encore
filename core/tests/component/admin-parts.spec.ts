// ENC-ADMA-004 (00-shell §6): every admin part in every state on the gallery's Admin parts section, under quality(page)
// and axe at the admin's sizes (390 and 1280, 320 at 130 %), then each part's own states.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { frameQuery, type FrameParams } from '$lib/gallery/enc/registry';
import { t } from '$lib/copy/en-admin';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = {
	phone: { width: 390, height: 844 },
	small: { width: 320, height: 700 },
	wide: { width: 1280, height: 800 }
};

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=AdminParts', '[data-demo="workers"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, size: keyof typeof SIZES, p: Partial<FrameParams> = {}): Promise<void> {
	await page.setViewportSize(SIZES[size]);
	await watchQuality(page);
	const q = frameQuery({
		frame: size === 'wide' ? 'wide' : 'phone',
		text: p.text ?? 100,
		phase: 'peak',
		reduceMotion: !!p.reduceMotion,
		section: 'AdminParts'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-demo="workers"] [data-worker]').first().waitFor();
}

const demo = (page: Page, id: string) => page.locator(`[data-demo="${id}"]`);

for (const [size, text] of [
	['phone', 100],
	['wide', 100],
	['small', 130],
	['wide', 130]
] as const)
	test(`ADM parity: every admin part passes quality and axe at ${SIZES[size].width}, text ${text}`, async ({
		page
	}, testInfo) => {
		await open(page, size, { text });
		await page.screenshot({
			path: testInfo.outputPath(`admin-parts-${SIZES[size].width}-t${text}.png`),
			fullPage: true
		});
		const q = await quality(page, { surface: 'admin', skip: ['focus'] as const });
		const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
		const found = [
			...(q.length ? [formatFailures(q)] : []),
			...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
		];
		expect(found, found.join('\n')).toEqual([]);
	});

test('AdminPage: the h1 takes focus and the title; the Songs switcher shows on the phone only', async ({ page }) => {
	await open(page, 'phone');
	const head = demo(page, 'page').getByRole('heading', { level: 1, name: 'Workers' });
	await expect(head).toBeFocused();
	await expect(page).toHaveTitle(t.admin.shell.docTitle('Workers'));
	const nav = demo(page, 'page').getByRole('navigation', { name: t.admin.parts.songsSwitch.label });
	await expect(nav.getByRole('link', { name: t.admin.parts.songsSwitch.library })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(nav.getByRole('link', { name: t.admin.parts.songsSwitch.metrics })).not.toHaveAttribute('aria-current');
	await open(page, 'wide');
	await expect(nav).toBeHidden();
});

test('StatusChip and NeedsYouRow: each state with its icon and word', async ({ page }) => {
	await open(page, 'phone');
	for (const kind of ['ok', 'warn', 'no', 'off', 'info'])
		await expect(demo(page, 'status-chip').locator(`[data-kind="${kind}"] svg`).first()).toBeVisible();
	await expect(
		demo(page, 'status-chip').locator('[data-kind="info"] [role="status"], [data-kind="info"] svg')
	).not.toHaveCount(0);
	const rows = demo(page, 'needs-you').locator('li');
	await expect(rows).toHaveCount(5);
	for (const [level, word] of Object.entries(t.admin.parts.needsYou))
		await expect(demo(page, 'needs-you').locator(`li[data-level="${level}"]`)).toContainText(word);
});

test('ErrorLine: two lines, and "Show the whole error" only when that cut it', async ({ page }) => {
	await open(page, 'phone');
	const more = t.admin.parts.errorLine.more;
	const lines = demo(page, 'error-line');
	await expect(lines.locator('#err-short + button')).toHaveCount(0);
	const button = lines.getByRole('button', { name: more });
	await expect(button).toHaveCount(1);
	const clamped = (await lines.locator('#err-long').boundingBox())!.height;
	await button.click();
	await expect(button).toHaveCount(0);
	expect((await lines.locator('#err-long').boundingBox())!.height).toBeGreaterThan(clamped);
});

test('WorkerRow: status, now, jobs and badges per worker; the end badges wrap last on the phone, beside the text wide', async ({
	page
}) => {
	await open(page, 'phone');
	const w = t.admin.workers;
	const row = (id: string) => demo(page, 'workers').locator(`li:not([data-compact]) [data-worker="${id}"]`);
	await expect(row('stage-gpu')).toContainText(w.status.working);
	await expect(row('stage-gpu')).toContainText(w.now(w.doing.stems, 'Valerie', 42));
	await expect(row('stage-gpu')).toContainText(w.badge.changed(2));
	// R5-99: the machine facts are the worker page's, not the row's.
	await expect(row('stage-gpu')).not.toContainText('NVIDIA RTX 3060');
	await expect(row('kitchen-laptop')).toContainText(w.status.idle);
	await expect(row('old-mini')).toContainText(w.jobOff(w.job.stems));
	await expect(row('attic-pc')).toContainText(w.status.offline('2 h 15 min ago'));
	await expect(row('attic-pc')).toContainText(w.jobWhenBack(w.job.fetch));
	await expect(row('study-mac')).toContainText(w.status.missing);
	await expect(row('study-mac')).not.toContainText("Can't run its model");
	await expect(row('den-box')).toContainText(w.status.problem('out of disk'));
	// The drawer's compact row has no Now line and no job chips.
	const compact = demo(page, 'workers').locator('li[data-compact]');
	await expect(compact).not.toContainText(w.job.fetch);

	const bottom = async (sel: string) => {
		const b = (await row('stage-gpu').locator(sel).boundingBox())!;
		return { top: b.y, bottom: b.y + b.height };
	};
	expect((await bottom('.end')).top, 'phone: the end badges sit under the job chips').toBeGreaterThanOrEqual(
		(await bottom('.jobs')).bottom - 1
	);
	// The name line is one line tall, so the status follows it with no gap.
	expect((await bottom('.state')).top - (await bottom('.who')).bottom, 'phone: no gap under the name').toBeLessThan(12);
	await open(page, 'wide');
	const [end, body] = [
		(await row('stage-gpu').locator('.end').boundingBox())!,
		(await row('stage-gpu').locator('.body').boundingBox())!
	];
	expect(end.x, 'laptop: the end badges sit beside the text').toBeGreaterThanOrEqual(body.x + body.width);
	// The row is one link, at least a row tall.
	expect((await row('stage-gpu').boundingBox())!.height).toBeGreaterThanOrEqual(64);
});

test('FilterBar: the primary filter always shows; the rest fold into More filters on the phone, inline on a laptop', async ({
	page
}, testInfo) => {
	const fl = t.admin.metrics.filter;
	const bar = (id: string) => demo(page, 'filter-bar').locator(`[data-filter-bar="${id}"]`);
	const shot = (name: string) => demo(page, 'filter-bar').screenshot({ path: testInfo.outputPath(`${name}.png`) });
	await open(page, 'phone');
	await shot('filter-bar-390');
	await expect(bar('fb-none').getByRole('heading', { name: fl.title })).toBeVisible();
	await expect(bar('fb-none').locator('#fb-none-n')).toHaveText(fl.attempts(138));
	await expect(bar('fb-none').getByLabel(fl.range)).toBeVisible();
	await expect(bar('fb-none').locator('summary')).toHaveText(fl.more(0));
	await expect(bar('fb-none').getByLabel(fl.worker)).toBeHidden();
	await expect(bar('fb-on').locator('summary')).toHaveText(fl.more(2));
	await expect(bar('fb-on').getByLabel(fl.worker)).toBeVisible();
	await bar('fb-none').locator('summary').click();
	await expect(bar('fb-none').getByLabel(fl.worker)).toBeVisible();
	await expect(bar('fb-alone').locator('details, small')).toHaveCount(0);
	await open(page, 'wide');
	await expect(bar('fb-none').locator('details')).toHaveCount(0);
	await expect(bar('fb-none').getByLabel(fl.worker)).toBeVisible();
	await expect(bar('fb-none').getByLabel(fl.model)).toBeVisible();
	await shot('filter-bar-1280');
	await open(page, 'small', { text: 130 });
	await shot('filter-bar-320-t130');
});

test('the empty and first-run block is C16 EmptyCard', async ({ page }) => {
	await open(page, 'phone');
	await expect(demo(page, 'empty').getByRole('heading')).toBeVisible();
});

test('#5117: the rest of the admin parts, each in its screen copy', async ({ page }) => {
	await open(page, 'phone');
	await expect(demo(page, 'status-chip').locator('[data-chip="icon-only"]')).toContainText(t.admin.worker.result.ready);
	await expect(demo(page, 'command').locator('#cmd-worker')).toContainText(t.admin.workers.empty.cmd);
	await expect(demo(page, 'command').getByRole('button', { name: t.admin.copy.label })).toHaveCount(1);
	const banners = demo(page, 'conn').locator('[data-region="admin-conn-banner"]');
	await expect(banners).toHaveText([`${t.admin.conn.title} ${t.admin.conn.line}`, t.admin.conn.back]);
	await expect(demo(page, 'link-row')).toContainText(t.admin.access.key.fixed);
	await expect(demo(page, 'head-switch').getByRole('switch')).toHaveCount(4);
	const q = t.admin.jobs.quality;
	const thumbs = demo(page, 'quality').locator('[data-slot="slider-thumb"]');
	await expect(thumbs.nth(1)).toHaveAttribute('aria-valuetext', q.output(q.custom, 'htdemucs_6s'));
	// The thumb is a 44 px target around its 16 px dot.
	const box = (await thumbs.first().boundingBox())!;
	expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
	await expect(demo(page, 'model-picker')).toContainText(t.admin.jobs.missing);
	await expect(demo(page, 'model-picker')).toContainText(t.admin.jobs.slowCpu);
});

test('#5112, #5111, #5119: A-11 chips, the admin SettingsRow forms, the power confirm and the admin disclosure', async ({
	page
}) => {
	await open(page, 'phone');
	const lib = t.admin.library;
	const chips = demo(page, 'chips');
	await expect(chips.getByRole('group', { name: lib.viewLabel })).toHaveCount(2);
	await expect(chips.getByRole('group', { name: lib.filterLabel }).locator('button')).toHaveText(
		Object.values(lib.filter)
	);
	const rows = demo(page, 'settings-row');
	await expect(rows.getByRole('radio', { name: t.admin.sources.audio.yt })).toBeChecked();
	await rows.locator('[data-row="power"]').getByRole('switch').press('Space');
	const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
	await expect(dialog).toContainText(t.admin.account.power.grants[0]!);
	await expect(dialog).toContainText(t.admin.account.power.signsOut);
	await page.keyboard.press('Escape');
	const disc = demo(page, 'disclosure');
	await expect(disc.locator('details')).toHaveCount(2);
	await expect(disc.locator('details[open]')).toHaveCount(1);
});
