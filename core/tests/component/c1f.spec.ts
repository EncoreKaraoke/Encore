// C1f on the gallery (02 C1f, H-05; QA-08, QA-09): every Room row and Room sheet state at 390 and 1280, 100 % and 130 %,
// under quality(page) and axe; the row's name, the sheet's host variants, its ‹ on phone only, and End the night.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { PHASES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const STATES = ['sheet-none', 'sheet-host', 'sheet-other', 'sheet-fix', 'sheet-locked', 'sheet-empty'].concat([
	'sheet-offline',
	'sheet-wide-close'
]);
const SIZES = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } } as const;
const s = en.room.sheet;

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=C1f', '[data-c1f]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function openC1f(page: Page, p: Partial<FrameParams> & { state?: string } = {}): Promise<void> {
	const frame = p.frame ?? 'phone';
	await page.setViewportSize(SIZES[frame === 'wide' ? 'wide' : 'phone']);
	await page.emulateMedia({ reducedMotion: p.reduceMotion ? 'reduce' : 'no-preference' });
	await watchQuality(page);
	const q = frameQuery({
		frame,
		text: p.text ?? 100,
		phase: p.phase ?? 'peak',
		reduceMotion: !!p.reduceMotion,
		section: 'C1f'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${p.state ? `&c1f=${p.state}` : ''}`, {
		waitUntil: 'networkidle'
	});
	await page.locator('[data-c1f]').waitFor();
}

const sheet = (page: Page) => page.locator('[data-room-sheet]');

/** `walk`: the focus walk reaches every stop (#2203), so it runs once per frame size, at text 100, peak, motion on. */
async function check(page: Page, frame: 'phone' | 'wide', walk = false): Promise<string[]> {
	const q = await quality(page, { surface: frame, ...(walk ? {} : { skip: ['focus'] as const }) });
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	return [
		...(q.length ? [formatFailures(q)] : []),
		...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	];
}

for (const frame of ['phone', 'wide'] as const)
	for (const text of [100, 130] as const)
		test(`QA-08, QA-09: the Room rows and every Room sheet state pass quality and axe at ${frame}, text ${text}`, async ({
			page
		}) => {
			test.setTimeout(180_000);
			const found: string[] = [];
			await openC1f(page, { frame, text });
			for (const f of await check(page, frame, text === 100)) found.push(`rows: ${f}`);
			for (const state of STATES) {
				await openC1f(page, { frame, text, state });
				await expect(sheet(page), state).toBeVisible();
				for (const f of await check(page, frame, text === 100)) found.push(`${state}: ${f}`);
			}
			expect(found, found.join('\n')).toEqual([]);
		});

test('QA-08: the host Room sheet passes in every phase with reduced motion on and off', async ({ page }) => {
	const found: string[] = [];
	for (const phase of PHASES)
		for (const reduceMotion of [false, true]) {
			await openC1f(page, { phase, reduceMotion, state: 'sheet-host' });
			for (const f of await check(page, 'phone')) found.push(`${phase} ${reduceMotion}: ${f}`);
		}
	expect(found, found.join('\n')).toEqual([]);
});

test('H-05 §4: the Room row is a dialog button whose name says host and setup to fix', async ({ page }) => {
	await openC1f(page);
	const rows = page.locator('[data-room-row]');
	await expect(rows.nth(0)).toHaveAttribute('aria-haspopup', 'dialog');
	await expect(rows.nth(0)).toHaveAccessibleName(en.room.sheet.title);
	await expect(rows.nth(1)).toHaveAccessibleName(en.room.sheet.title + en.drawer.roomHostVh);
	await expect(rows.nth(1)).toContainText(en.host.badge);
	await expect(rows.nth(2)).toHaveAccessibleName(en.room.sheet.title + en.drawer.roomHostVh + en.drawer.roomFixVh(2));
	await expect(rows.nth(2).locator('[data-warn-dot]')).toBeVisible();
	await expect(rows.nth(0).locator('[data-warn-dot]')).toHaveCount(0);
	await rows.nth(1).click();
	await expect(sheet(page)).toBeVisible();
});

test('H-05 §5: the host rows: Host controls with HOST, the other host and phone quiet, Take host', async ({ page }) => {
	await openC1f(page, { state: 'sheet-host' });
	const host = sheet(page);
	await expect(host.getByRole('heading', { level: 2 })).toHaveText(`${s.title} ${en.host.badge}`);
	await expect(host).toContainText(en.host.take.youTitle);
	await expect(host).toContainText(en.host.ctl.title);
	// Lean (#3688): the host row's helper is the lock count, the other host's only says a quiet phone, Take host has none.
	await expect(host).toContainText(s.nLocked(2));

	await openC1f(page, { state: 'sheet-other' });
	await expect(sheet(page)).toContainText(s.otherHost('Alex'));
	await expect(sheet(page)).toContainText(s.otherQuiet);
	await expect(sheet(page)).not.toContainText(en.host.take.youTitle);

	await openC1f(page, { state: 'sheet-none' });
	await expect(sheet(page)).toContainText(en.host.take.yes);

	await openC1f(page, { state: 'sheet-fix' });
	await expect(sheet(page)).toContainText(s.toFix(2));
	await expect(sheet(page)).toContainText(en.room.hub.title);
});

test('H-05 §6, R3-18: the ‹ back to the drawer shows on phone only, and the focus order starts title, ‹, ×', async ({
	page
}) => {
	await openC1f(page, { state: 'sheet-host' });
	const d = sheet(page);
	await expect(d.getByRole('heading', { level: 2 })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(d.getByRole('button', { name: s.back })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(d.getByRole('button', { name: en.state.close, exact: true })).toBeFocused();
	await d.getByRole('button', { name: s.back }).click();
	await expect(d).toHaveCount(0);

	await openC1f(page, { frame: 'wide', state: 'sheet-host' });
	await expect(sheet(page)).toBeVisible();
	await expect(sheet(page).getByRole('button', { name: s.back })).toHaveCount(0);
});

for (const text of [100, 130] as const)
	test(`H-05 at phone × ${text} %: the title and its HOST tag sit ${text === 130 ? 'on their own row under' : 'beside'} the ‹ and the ×`, async ({
		page
	}) => {
		await openC1f(page, { text, state: 'sheet-host' });
		const d = sheet(page);
		const title = await d.getByRole('heading', { level: 2 }).boundingBox();
		const back = await d.getByRole('button', { name: s.back }).boundingBox();
		expect(title!.y >= back!.y + back!.height - 1).toBe(text === 130);
	});

test('H-09: End the night asks first, with One more song only while songs wait; locked says who', async ({ page }) => {
	await openC1f(page, { state: 'sheet-host' });
	await sheet(page)
		.getByRole('button', { name: new RegExp(en.host.control.night.label) })
		.click();
	const confirm = page.getByRole('alertdialog');
	await expect(confirm).toContainText(en.confirm.endNight.title);
	await expect(confirm).toContainText(en.confirm.endNight.body(2));
	await expect(confirm.getByRole('button', { name: en.confirm.endNight.alt })).toBeVisible();

	await openC1f(page, { state: 'sheet-empty' });
	await sheet(page)
		.getByRole('button', { name: new RegExp(en.host.control.night.label) })
		.click();
	await expect(page.getByRole('alertdialog').getByRole('button', { name: en.confirm.endNight.alt })).toHaveCount(0);

	// Locked, the row is C13's lock row (C-24): who locked it and who to ask, in place of the helper.
	await openC1f(page, { state: 'sheet-locked' });
	await expect(sheet(page)).toContainText(`${en.host.locked.plateLead('Alex')} · ${en.host.ask('Alex')}`);
});
