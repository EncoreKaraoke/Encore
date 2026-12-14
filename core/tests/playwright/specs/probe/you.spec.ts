// ENC-YOU-129 (G-29 You; D-02, D-34, D-35; C-SET-01): You on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so the `?at=` states are reached through the real APIs (take host, keep);
// AT-04's parity pairs run once G-29's switch PR serves /you unpreviewed; G-30 to G-37's own pages are their PRs'.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';
import { toast } from '../../world/toast';

const h = en.you.home;
const YOU = '[data-screen="G-29"]';
const roomRow = (page: Page) => page.locator(`${YOU} [data-region="group-room"]`);
const about = (page: Page) => page.locator(`${YOU} [data-region="group-about"]`);
const leave = (page: Page) => page.locator(`${YOU} [data-region="group-leave"]`);

const shot = async (page: Page, name: string) => {
	const dir = process.env.YOU_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

test.describe('previewed', () => {
	test('G-29-AT-01, AT-10: at 320 and 130 % Room settings is in view; the chip names you, with no Host label', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/you');
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(page.locator(`${YOU} h1`)).toHaveText(en.nav.you);
		await expect(page.locator(`${YOU} h1`)).toBeFocused();
		await expect(roomRow(page).getByText(en.room.hub.title)).toBeInViewport();
		const chip = page.locator(`${YOU} [data-region="me"]`);
		await expect(chip).toContainText('Sam');
		await expect(chip).not.toContainText(en.singer.you);
		await expect(chip.getByText(en.singer.host, { exact: true })).toHaveCount(0);
		await shot(page, 'you-320-130');
		await page.evaluate(() => delete document.documentElement.dataset.text);
		for (const [width, height] of [
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await shot(page, `you-${width}x${height}`);
		}
	});

	test('G-29-AT-05: the Room settings line follows the host; Account says Tonight, then Kept, with a Log out row', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		await page.goto('/you');
		// R5-40: no host, no second line.
		await expect(roomRow(page).locator('small')).toHaveCount(0);
		await expect(about(page)).toContainText(en.room.sheet.tonight);
		await expect(leave(page).getByText(h.logout)).toHaveCount(0);
		await expect(leave(page).getByText(h.delhist)).toHaveCount(0);
		await shot(page, 'you-390-default');

		// You take host: the line says so, and the chip shows Host.
		expect((await page.request.post('/api/room/host', { data: {} })).ok()).toBe(true);
		await expect(roomRow(page)).toContainText(en.host.take.youTitle);
		await expect(page.locator(`${YOU} [data-region="me"]`)).toContainText(en.singer.host);

		// Someone else is host: their name, no " · 0 locked".
		const bo = await world.openPhone('Bo');
		expect((await page.request.delete('/api/room/host', { data: {} })).ok()).toBe(true);
		expect((await bo.request.post('/api/room/host', { data: {} })).ok()).toBe(true);
		await expect(roomRow(page)).toContainText(h.roomOtherHost('Bo', 0));
		await expect(roomRow(page)).not.toContainText('locked');

		// Kept on this phone: Account says Kept, Log out shows, and Delete history waits at 0 nights.
		expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
		await page.reload();
		await expect(about(page)).toContainText(h.accountKept);
		await expect(leave(page).getByText(h.logout)).toBeVisible();
		const delhist = leave(page).locator('[data-row="delhist"]');
		await expect(delhist).toContainText(h.noHistory);
		await expect(delhist.getByRole('button')).toBeDisabled();
	});

	test('G-29-AT-06: Bigger text sets data-text 130 and says Saved; a reload keeps it', async ({ world }) => {
		const page = await world.openPhone('Cy');
		await page.goto('/you');
		const toggle = page.locator(YOU).getByRole('switch', { name: new RegExp(h.bigText) });
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await expect(page.locator('html')).toHaveAttribute('data-text', '130');
		await expect(page.locator(YOU).getByRole('status').filter({ hasText: en.state.saved })).toBeVisible();
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-text', '130');
		await expect(page.locator(YOU).getByRole('switch', { name: new RegExp(h.bigText) })).toHaveAttribute(
			'aria-checked',
			'true'
		);
	});

	test('G-29-AT-09: offline, Leave waits and says why; Bigger text still toggles', async ({ world }) => {
		const page = await world.openPhone('Di');
		await page.goto('/you');
		await expect(page.locator(YOU)).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		// Lean P3 (#3706): Leave dims and keeps its helper; a tap says why in a toast, and opens no confirm.
		const leaveRow = leave(page).locator('[data-row="leave"] button');
		await expect(leaveRow).toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
		await expect(leave(page)).not.toContainText(en.state.conn.wait);
		// `force`: Playwright won't tap an aria-disabled control, which is the tap P3 answers.
		await leaveRow.click({ force: true });
		await expect(page.locator('[data-sonner-toaster]').getByText(en.state.conn.tapToast)).toBeVisible();
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		const toggle = page.locator(YOU).getByRole('switch', { name: new RegExp(h.bigText) });
		await toggle.click();
		await expect(page.locator('html')).toHaveAttribute('data-text', '130');
		await page.context().setOffline(false);
	});

	test('G-29-AT-02: quality() at 320, 390, 768 and 1280 at 100 and 130 %; every row at least size.row; no sideways scroll', async ({
		world
	}) => {
		const page = await world.openPhone('Fay');
		await watchQuality(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const)
			for (const big of [false, true]) {
				const at = `${width} at ${big ? 130 : 100} %`;
				await page.setViewportSize({ width, height });
				await page.goto('/you');
				await expect(page.locator(`${YOU} h1`)).toHaveText(en.nav.you);
				await page.evaluate((on) => {
					if (on) document.documentElement.dataset.text = '130';
					else delete document.documentElement.dataset.text;
				}, big);
				const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
				expect(await quality(page, opts), at).toEqual([]);
				const { rows, row, wide } = await page.evaluate((sel) => {
					const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--enc-size-row'));
					const heights = [...document.querySelectorAll(`${sel} .setr`)].map((el) => el.getBoundingClientRect().height);
					const d = document.documentElement;
					return { rows: heights, row: px, wide: d.scrollWidth > d.clientWidth };
				}, YOU);
				expect(rows.length, at).toBeGreaterThan(5);
				for (const r of rows) expect(r, `${at}: a row under size.row`).toBeGreaterThanOrEqual(row - 0.5);
				expect(wide, `${at}: sideways scroll`).toBe(false);
				// The chip's colour comes with its name.
				await expect(page.locator(`${YOU} [data-region="me"]`)).toContainText('Fay');
			}
	});

	test('G-29-AT-07: Tab runs the rows in §6’s order, each with the cyan focus ring; Space on Bigger text toggles it', async ({
		world
	}) => {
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
		for (const label of [
			en.room.hub.title,
			en.you.name.title,
			en.you.account.title,
			en.you.nights.title,
			en.playlist.list.title,
			h.bigText,
			en.you.phone.title,
			en.you.help.title,
			en.confirm.leave.yes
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
			if (label === h.bigText) {
				await page.keyboard.press('Space');
				await expect(page.locator('html')).toHaveAttribute('data-text', '130');
				await expect(page.locator(YOU).getByRole('switch', { name: new RegExp(h.bigText) })).toHaveAttribute(
					'aria-checked',
					'true'
				);
			}
		}
	});

	test('G-29-AT-08: under reduced motion, toggling Bigger text runs no animation', async ({ world }) => {
		const page = await world.openPhone('Hal');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/you');
		const toggle = page.locator(YOU).getByRole('switch', { name: new RegExp(h.bigText) });
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		const running = () =>
			page.evaluate(
				() =>
					document
						.getAnimations()
						.filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1).length
			);
		for (const on of ['true', 'false']) {
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', on);
			expect(await running(), `toggled ${on === 'true' ? 'on' : 'off'}`).toBe(0);
		}
	});

	test('G-29-AT-03: Name and colour opens /you/name; Back is You, and Back again the tab page before it', async ({
		world
	}) => {
		const page = await world.openPhone('Ivy');
		await page.goto('/');
		await page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first().click();
		await expect(page.locator(YOU)).toBeVisible();
		await about(page)
			.getByRole('link', { name: new RegExp(en.you.name.title) })
			.click();
		await expect(page).toHaveURL(/\/you\/name$/);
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
		await about(page)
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

	test("G-37 (#5014): Leave after the close goes to /ended, not Couldn't save, and Back doesn't reach /you", async ({
		world
	}) => {
		// End now's Undo window is the server's wall clock (END_UNDO_MS, 1 min): a real wait, as ended.spec.ts's.
		test.setTimeout(150_000);
		const ana = await world.openPhone('Ana');
		expect((await ana.request.post('/api/room/host')).status()).toBe(200);
		const flo = await world.openPhone('Flo');
		await flo.goto('/');
		await flo.goto('/you');
		await expect(flo.locator(YOU)).toBeVisible();
		// Flo's phone hears nothing of the end until its next write, which is the Leave below.
		expect((await flo.request.post('/api/dev/hold-end', { data: {} })).status()).toBe(200);
		expect((await ana.request.post('/api/room/night/end', { data: {} })).status()).toBe(200);
		const ended = Date.now();
		await expect(ana).toHaveURL(/\/ended$/);
		await expect.poll(() => Date.now() - ended, { timeout: 90_000, intervals: [5_000] }).toBeGreaterThan(62_000);
		await expect(flo, 'the held phone is still on You').toHaveURL(/\/you$/);
		await expect(flo.locator(YOU)).toBeVisible();

		await leave(flo).locator('[data-row="leave"]').getByRole('button', { name: en.confirm.leave.yes }).click();
		await flo.getByRole('alertdialog').getByRole('button', { name: en.confirm.leave.yes }).click();
		await expect(flo).toHaveURL(/\/ended$/);
		await expect(flo.locator('[data-screen="S-07"] h1')).toHaveText(en.state.ended.title);
		await expect(toast(flo).filter({ hasText: en.state.couldntSaveShort })).toHaveCount(0);
		await flo.goBack();
		await expect(flo.locator(YOU)).toHaveCount(0);
	});
});

test('#5369 nit 1: on each settings page, the groups are h2s under its h1, none skipping a level', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
	for (const [path, screen] of [
		['/you', 'G-29'],
		['/you/account', 'G-31'],
		['/you/nights', 'G-33'],
		['/you/phone', 'G-35'],
		['/you/help', 'G-36']
	] as const) {
		await page.goto(path);
		const main = page.locator(`[data-screen="${screen}"]`);
		await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(main.getByRole('heading', { level: 2 }).first()).toBeVisible();
		await expect(main.getByRole('heading', { level: 3 }), path).toHaveCount(0);
	}
});
