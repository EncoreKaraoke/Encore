// C1c on the gallery (02 C1c, C-DRW-05; QA-08, QA-09): every NowCard state at 390 and 1280, in every phase with
// reduced motion on and off, under quality(page) and axe; then each state's parts and the keyboard path.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { PHASES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';
import { splitDots } from '$lib/copy/sep';

/** The full card's byline is a DotLine (#4219): its dots are `::before` with empty alt text, so its text is the items. */
const byline = (names: string, artist: string) => splitDots(en.drawer.byline(names, artist)).join('');

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } } as const;

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=C1c', '[data-state-name="playing"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function openC1c(page: Page, p: Partial<FrameParams> = {}): Promise<void> {
	const frame = p.frame ?? 'phone';
	await page.setViewportSize(SIZES[frame === 'wide' ? 'wide' : 'phone']);
	await page.emulateMedia({ reducedMotion: p.reduceMotion ? 'reduce' : 'no-preference' });
	await watchQuality(page);
	const q = frameQuery({
		frame,
		phase: p.phase ?? 'peak',
		reduceMotion: !!p.reduceMotion,
		section: 'C1c'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-state-name]').first().waitFor();
}

const state = (page: Page, id: string) => page.locator(`[data-state-name="${id}"]`);

/** `walk`: the focus walk reaches every stop (#2203), so it runs once per frame size, at peak, motion on. */
async function check(page: Page, frame: 'phone' | 'wide', walk = false): Promise<string[]> {
	const q = await quality(page, { surface: frame, ...(walk ? {} : { skip: ['focus'] as const }) });
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	return [
		...(q.length ? [formatFailures(q)] : []),
		...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	];
}

for (const frame of ['phone', 'wide'] as const)
	test(`QA-08, QA-09: every NowCard state passes quality and axe at ${frame}`, async ({ page }) => {
		await openC1c(page, { frame });
		expect(await state(page, 'playing').count()).toBe(1);
		const found = await check(page, frame, true);
		expect(found, found.join('\n')).toEqual([]);
	});

test('QA-08: every NowCard state passes in every phase with reduced motion on and off', async ({ page }) => {
	test.setTimeout(120_000);
	const found: string[] = [];
	for (const phase of PHASES)
		for (const reduceMotion of [false, true]) {
			await openC1c(page, { phase, reduceMotion });
			for (const f of await check(page, 'phone')) found.push(`${phase} ${reduceMotion}: ${f}`);
		}
	expect(found, found.join('\n')).toEqual([]);
});

test('C1c playing: title, byline, reactions for the singer, progress and the playback row', async ({ page }) => {
	await openC1c(page);
	const s = state(page, 'playing');
	await expect(s.getByRole('heading', { name: 'Mr Brightside' })).toBeVisible();
	await expect(s).toContainText(byline('Theo', 'The Killers'));
	await expect(s.getByRole('group', { name: en.cheer.groupAria('Theo') })).toBeVisible();
	await expect(s.getByRole('progressbar', { name: en.drawer.progressAria })).toHaveAttribute('aria-valuenow', '38');
	await expect(s).toContainText('1:24');
	await expect(s).toContainText('−2:18');
	await expect(s.getByRole('button', { name: en.host.control.skip.label })).toBeEnabled();
	await expect(state(page, 'paused')).toContainText(en.drawer.pausedAt('1:24'));
	await expect(state(page, 'paused').getByRole('button', { name: en.room.playback.resume })).toBeVisible();
	await expect(state(page, 'duet')).toContainText(byline('Theo + Priya', 'Lady Gaga & Bradley Cooper'));
});

test('C1c while you sing: no reactions, the ripple counts people, and Skip is End song', async ({ page }) => {
	await openC1c(page);
	for (const id of ['mine-quiet', 'mine-cheered']) {
		const s = state(page, id);
		await expect(s.getByRole('group', { name: /^Reactions for/ })).toHaveCount(0);
		await expect(s.getByRole('button', { name: en.room.playback.endSong })).toBeVisible();
	}
	// No cheers yet: no ripple at all (the owner's less-text rule), only its empty live region.
	await expect(state(page, 'mine-quiet').locator('.rip')).toHaveCount(0);
	await expect(state(page, 'mine-quiet')).not.toContainText('cheered');
	await expect(state(page, 'mine-cheered')).toContainText(en.cheer.ripple(4, en.cheer.names('Jo', 'Priya')));
});

test('C1c nothing playing: says it once with one Find a song, and no playback row', async ({ page }) => {
	await openC1c(page);
	const s = state(page, 'nothing');
	await expect(s.getByRole('heading', { name: en.nowbar.nobody })).toBeVisible();
	await expect(s.locator('.sub')).toHaveCount(0);
	await expect(s.getByRole('button', { name: en.line.findSong })).toHaveCount(1);
	await expect(s.getByRole('group', { name: en.room.playback.label })).toHaveCount(0);
	const next = state(page, 'nothing-up-next');
	await expect(next).toContainText(en.drawer.upNext('Priya', false));
	await expect(next.getByRole('button', { name: en.line.findSong })).toHaveCount(0);
	const pre = state(page, 'pre-party');
	await expect(pre.getByRole('button', { name: en.drawer.setupFix(2) })).toBeVisible();
	await expect(pre.getByRole('button', { name: en.host.control.skip.label })).toBeDisabled();
});

test('C1c offline: the playback row is disabled and described by the reconnecting line', async ({ page }) => {
	await openC1c(page);
	const s = state(page, 'offline');
	const row = s.getByRole('group', { name: en.room.playback.label });
	await expect(row).toHaveAccessibleDescription(en.state.offlineLine);
	for (const b of await row.getByRole('button').all()) await expect(b).toBeDisabled();
});

test('C-DRW-05: the compact card is one row with Clap and ▾, and nothing else', async ({ page }) => {
	await openC1c(page);
	const s = state(page, 'compact');
	await expect(s.getByRole('button', { name: en.cheer.clapFor('Theo') })).toBeVisible();
	await expect(s.getByRole('button', { name: en.drawer.cardMoreAria })).toBeVisible();
	await expect(s.getByRole('progressbar')).toHaveCount(0);
	await expect(s.getByRole('group', { name: en.room.playback.label })).toHaveCount(0);
	const mine = state(page, 'compact-mine');
	await expect(mine.getByRole('button', { name: /^Clap/ })).toHaveCount(0);
	await expect(mine.getByRole('button', { name: en.drawer.cardMoreAria })).toBeVisible();
});

test('#6285: with several Claps on one combo, only the pressed one says ×10', async ({ page }) => {
	await openC1c(page);
	// The gallery's cards share the page's one cheer stream, as the canvas's band and panel Claps do.
	const clap = state(page, 'playing').getByRole('button', { name: en.cheer.clapFor('Theo') });
	const box = (await clap.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await expect(clap.locator('[data-combo-said]')).toHaveText(en.cheer.combo(10), { timeout: 5_000 });
	expect(await page.locator('[data-combo-badge]').count()).toBeGreaterThan(1);
	// Any line saying the count, ×10 or (past 25) ×25: one, never one per Clap.
	const saying = new RegExp(`^(${en.cheer.combo(10)}|${en.cheer.combo(25)})$`);
	await expect(page.locator('[data-combo-said]', { hasText: saying })).toHaveCount(1);
	await page.mouse.up();
});

test('QA-08 keyboard: Tab reaches Clap, +4, then Restart, Pause, Skip; Enter opens the other four', async ({
	page
}) => {
	await openC1c(page);
	const s = state(page, 'playing');
	const clap = s.getByRole('button', { name: en.cheer.clapFor('Theo') });
	await clap.focus();
	await page.keyboard.press('Tab');
	const more = s.getByRole('button', { name: `${en.cheer.moreGlyph} · ${en.cheer.moreAria}` });
	await expect(more).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(s.getByRole('button', { name: en.cheer.forAria(en.cheer.love, 'Theo') })).toBeVisible();
	await expect(s.getByRole('button', { name: en.cheer.fewerAria })).toHaveAttribute('aria-expanded', 'true');
	for (const name of [en.cheer.love, en.cheer.fire, en.cheer.star, en.cheer.again]) {
		await page.keyboard.press('Tab');
		await expect(s.getByRole('button', { name: en.cheer.forAria(name, 'Theo') })).toBeFocused();
	}
	for (const name of [en.room.playback.restart, en.room.playback.pause, en.host.control.skip.label]) {
		await page.keyboard.press('Tab');
		await expect(s.getByRole('button', { name })).toBeFocused();
	}
});
