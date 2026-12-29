// ENC-YOU-129 (G-29 You; D-02, D-34, D-35; C-SET-01): You on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so the `?at=` states are reached through the real APIs (take host, keep);
// AT-04's parity pairs run once G-29's switch PR serves /you unpreviewed; G-30 to G-37's own pages are their PRs'.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';
import { toast } from '../../world/toast';
import { ask, leaveRow } from '../../world/exits';

const h = en.you.home;
const YOU = '[data-screen="G-29"]';
const roomRow = (page: Page) => page.locator(`${YOU} [data-region="group-room"]`);
/** From 64em, About you's five rows; under it (ENC-NGYOU-001), the three doors under Tonight. */
const about = (page: Page) => page.locator(`${YOU} [data-region="group-about"]`);
const doors = (page: Page) => page.locator(`${YOU} :is([data-region="group-about"], [data-region="group-doors"])`);
const WIDE = { width: 1280, height: 800 };
/** ENC-NGSET-011: You has no exits; Leave is Profile's and Log out and Delete your history are Account's. */
const exits = (page: Page) => page.locator(`${YOU} :is([data-region="group-leave"], [data-confirm-row])`);

const shot = async (page: Page, name: string) => {
	const dir = process.env.YOU_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

test.describe('previewed', () => {
	// ENC-NGYOU-001: under the hero, Tonight's See in the line is the first control AT-01 keeps in view.
	test('G-29-AT-01, AT-10: at 320 the first control is in view; the hero names you, with no Host label', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/you');
		await expect(page.locator(`${YOU} h1`)).toHaveText(en.nav.you);
		await expect(page.locator(`${YOU} h1`)).toBeFocused();
		await expect(page.locator(YOU).getByRole('link', { name: en.you.tonight.seeLine })).toBeInViewport();
		const chip = page.locator(`${YOU} [data-region="me"]`);
		await expect(chip).toContainText('Sam');
		await expect(chip).not.toContainText(en.singer.you);
		await expect(chip.getByText(en.singer.host, { exact: true })).toHaveCount(0);
		await shot(page, 'you-320');
		for (const [width, height] of [
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await shot(page, `you-${width}x${height}`);
		}
	});

	// From 64em, where About you keeps its Account row and your chip (under it they are Profile's, ENC-NGYOU-001).
	test('G-29-AT-05, AT-SET-13: no Room settings row, host or not, and no exits; Account says Tonight, then Kept', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		await page.setViewportSize(WIDE);
		await page.goto('/you');
		// ENC-NGSET-003: the Room tab's ⚙ is Room settings' one door.
		await expect(roomRow(page)).toHaveCount(0);
		await expect(about(page)).toContainText(en.room.sheet.tonight);
		await expect(exits(page)).toHaveCount(0);
		await shot(page, 'you-390-default');

		// You take host: the chip shows Host, and still no host tools here.
		expect((await page.request.post('/api/room/host', { data: {} })).ok()).toBe(true);
		await expect(page.locator(`${YOU} [data-region="me"]`)).toContainText(en.singer.host);
		await expect(roomRow(page)).toHaveCount(0);
		await expect(page.locator(`${YOU} a[href="/room"]`)).toHaveCount(0);

		// Kept on this phone: Account says Kept, and You still has no exits (they are Account's).
		expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
		await page.reload();
		await expect(about(page)).toContainText(h.accountKept);
		await expect(exits(page)).toHaveCount(0);
	});

	test('G-29-AT-02: quality() at 320, 390, 768 and 1280; every row at least size.row; no sideways scroll', async ({
		world
	}) => {
		const page = await world.openPhone('Fay');
		await watchQuality(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const) {
			const at = String(width);
			await page.setViewportSize({ width, height });
			await page.goto('/you');
			await expect(page.locator(`${YOU} h1`)).toHaveText(en.nav.you);
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			expect(await quality(page, opts), at).toEqual([]);
			const { rows, row, wide } = await page.evaluate((sel) => {
				const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--enc-size-row'));
				const heights = [...document.querySelectorAll(`${sel} .setr`)].map((el) => el.getBoundingClientRect().height);
				const d = document.documentElement;
				return { rows: heights, row: px, wide: d.scrollWidth > d.clientWidth };
			}, YOU);
			// About you's five from 64em (ENC-NGSET-011 moved the exits to Profile and Account); under it the three doors,
			// Name and colour and Account being Profile's (ENC-NGYOU-001).
			expect(rows.length, at).toBe(width >= 1024 ? 5 : 3);
			for (const r of rows) expect(r, `${at}: a row under size.row`).toBeGreaterThanOrEqual(row - 0.5);
			expect(wide, `${at}: sideways scroll`).toBe(false);
			// The chip's colour comes with its name.
			await expect(page.locator(`${YOU} [data-region="me"]`)).toContainText('Fay');
		}
	});

	test('G-29-AT-07: Tab runs the rows in §6’s order, each with the cyan focus ring', async ({ world }) => {
		const page = await world.openPhone('Gus');
		await page.goto('/you');
		await expect(page.locator(`${YOU} h1`)).toBeFocused();
		const ring = await page.evaluate(() => {
			const probe = Object.assign(document.createElement('i'), {});
			probe.style.color = 'var(--enc-color-accent-focus)';
			document.body.append(probe);
			const c = getComputedStyle(probe).color;
			probe.remove();
			return c;
		});
		// ENC-NGSH-001: the header's avatar to Profile, top-right, comes first; then Tonight's See in the line and, with
		// no songs yet, Find a song (ENC-NGYOU-001).
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: en.nav.profile, exact: true })).toBeFocused();
		for (const name of [en.you.tonight.seeLine, en.line.findSong]) {
			await page.keyboard.press('Tab');
			await expect(page.locator(YOU).getByRole('link', { name })).toBeFocused();
		}
		for (const label of [
			en.search.sungBefore,
			en.you.nights.title,
			// ENC-NGSET-011: This phone, Help and Leave moved to Profile; ENC-NGYOU-001: Name and colour and Account too.
			en.playlist.list.title
		]) {
			await page.keyboard.press('Tab');
			const focused = await page.evaluate((you) => {
				const el = document.activeElement as HTMLElement | null;
				const s = el ? getComputedStyle(el) : null;
				return {
					row: !!el?.matches(`${you} .setr`),
					text: el?.textContent ?? '',
					outline: s ? `${s.outlineStyle} ${s.outlineColor}` : ''
				};
			}, YOU);
			expect(focused.row, `${label}: focus on a row`).toBe(true);
			expect(focused.text, 'the next row in §6').toContain(label);
			expect(focused.outline, `${label}: the focus ring`).toBe(`solid ${ring}`);
		}
	});

	// ENC-NGYOU-001: Name and colour is Profile's hero, the avatar's page.
	test('G-29-AT-03: Name and colour opens /you/name through Profile; Back is Profile, then You, then the tab page before it', async ({
		world
	}) => {
		const page = await world.openPhone('Ivy');
		await page.goto('/');
		await page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first().click();
		await expect(page.locator(YOU)).toBeVisible();
		await page.getByRole('link', { name: en.nav.profile, exact: true }).click();
		await expect(page).toHaveURL(/\/profile$/);
		await page.locator('[data-region="profile-hero"]').click();
		await expect(page).toHaveURL(/\/you\/name$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/profile$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/you$/);
		await expect(page.locator(YOU)).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL(/:\d+\/$/);
	});

	test('G-29-AT-03: Your playlists opens /playlists, and Back is You', async ({ world }) => {
		const page = await world.openPhone('Eve');
		await page.goto('/');
		await page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first().click();
		await expect(page.locator(YOU)).toBeVisible();
		await doors(page)
			.getByRole('link', { name: new RegExp(en.playlist.list.title) })
			.click();
		await expect(page).toHaveURL(/\/playlists$/);
		await page.goBack();
		await expect(page.locator(YOU)).toBeVisible();
	});
});

test.describe('the night ended while this phone missed it', () => {
	// The fixture door's hold (POST /api/dev/hold-end, #5184) needs ENCORE_FIXTURES=1 at run time as well as in the build.
	test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

	test("G-37 (#5014): Profile's Leave after the close goes to /ended, not Couldn't save, and Back doesn't reach Profile", async ({
		world
	}) => {
		// End now's Undo window is the server's wall clock (END_UNDO_MS, 1 min): a real wait, as ended.spec.ts's.
		test.setTimeout(150_000);
		const ana = await world.openPhone('Ana');
		expect((await ana.request.post('/api/room/host')).status()).toBe(200);
		const flo = await world.openPhone('Flo');
		const PROFILE = '[data-screen="profile"]';
		await flo.goto('/');
		await flo.goto('/profile');
		await expect(leaveRow(flo)).toBeEnabled({ timeout: 15_000 });
		// Flo's phone hears nothing of the end until its next write, which is the Leave below.
		expect((await flo.request.post('/api/dev/hold-end', { data: {} })).status()).toBe(200);
		expect((await ana.request.post('/api/room/night/end', { data: {} })).status()).toBe(200);
		const ended = Date.now();
		await expect(ana).toHaveURL(/\/ended$/);
		await expect.poll(() => Date.now() - ended, { timeout: 90_000, intervals: [5_000] }).toBeGreaterThan(62_000);
		await expect(flo, 'the held phone is still on Profile').toHaveURL(/\/profile$/);
		await expect(flo.locator(PROFILE)).toBeVisible();

		await leaveRow(flo).click();
		await ask(flo)
			.getByRole('button', { name: en.confirm.inRow.leave('').act, exact: true })
			.click();
		await expect(flo).toHaveURL(/\/ended$/);
		await expect(flo.locator('[data-screen="S-07"] h1')).toHaveText(en.state.ended.title);
		await expect(toast(flo).filter({ hasText: en.state.couldntSaveShort })).toHaveCount(0);
		await flo.goBack();
		await expect(flo.locator(PROFILE)).toHaveCount(0);
	});
});

test('#5369 nit 1: on each settings page, the groups are h2s under its h1, none skipping a level', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
	// ENC-NGSET-011: Account is one flat group with no title, so it has no h2 (and so no h3 either).
	for (const [path, screen, groups] of [
		['/you', 'G-29', true],
		['/you/account', 'G-31', false],
		['/you/nights', 'G-33', true],
		['/you/help', 'G-36', true]
	] as const) {
		await page.goto(path);
		const main = page.locator(`[data-screen="${screen}"]`);
		await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
		if (groups) await expect(main.getByRole('heading', { level: 2 }).first()).toBeVisible();
		else await expect(main.getByRole('heading', { level: 2 }), path).toHaveCount(0);
		await expect(main.getByRole('heading', { level: 3 }), path).toHaveCount(0);
	}
});
