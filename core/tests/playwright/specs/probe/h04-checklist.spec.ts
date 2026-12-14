// H-04 Setup checklist on a real build, previewed (DL-BLD-58): C-01's Ready for tonight once the party is on, over the
// hermetic box's real checks (no TV, no karaoke maker, no test song played).
// shortcut: no fixtures run in this build, so the `?at=` states are reached through the real APIs (start, host,
// locks). The sound "Needs you" path (AT-08) needs a TV with sound; ready-for-tonight.spec drives that route.
import type { Page, Request } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';

const p = en.room.check;
const CHECKS = '[data-region="checks"]';
const NEXT = '[data-region="next-step"]';
const rowOf = (page: Page, id: string) => page.locator(`${CHECKS} [data-check="${id}"]`);

async function start(page: Page): Promise<void> {
	const res = await page.request.post('/api/room/start', { data: {} });
	expect([200, 409]).toContain(res.status());
}
const shot = async (page: Page, name: string) => {
	const dir = process.env.H04_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};
const checkWrites = (page: Page) => {
	const seen: string[] = [];
	page.on('request', (r: Request) => {
		if (r.url().includes('/api/room/checks/')) seen.push(`${r.method()} ${new URL(r.url()).pathname}`);
	});
	return seen;
};

test.describe('previewed', () => {
	// C-01-AT-01 too: the hermetic box has no karaoke maker (`maker=off`). shortcut: it has no TV either, so the count
	// is more than the fixture's 1; a TV and a ready maker would make it exactly 1.
	test('H-04-AT-01, C-01-AT-01: at 320 and 130 % the "N to fix" button is in view; it moves focus to the first fix', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		await start(page);
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/room');
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(rowOf(page, 'make')).toContainText(p.make.not);
		const next = page.locator(NEXT).getByRole('button', { name: /^\d+ to fix$/ });
		await expect(next).toBeInViewport({ ratio: 1 });
		expect(await page.evaluate(() => scrollY)).toBe(0);
		await expect(
			page.locator(CHECKS).getByRole('heading', { name: en.room.checks.heading, exact: true })
		).toBeVisible();
		// Lean (R5-71): the gating rule is the heading's (i), not a sub line.
		await expect(page.locator(CHECKS).getByRole('button', { name: en.room.checks.howLabel })).toBeVisible();
		await shot(page, 'h04-320-130');
		await next.click();
		const focused = page.locator(`${CHECKS} [data-check] :focus`);
		await expect(focused).toBeInViewport();
		await expect(focused).toHaveText(p.tv.fix);
	});

	test('H-04-AT-05: Hide on my phone sends nothing, drops this phone’s count only, and Undo brings it back', async ({
		world
	}) => {
		const ana = await world.openPhone('Ana');
		const bo = await world.openPhone('Bo');
		await start(ana);
		await ana.goto('/room');
		await bo.goto('/room');
		const make = rowOf(ana, 'make');
		await expect(make).toContainText(p.make.not);
		const count = async (page: Page) =>
			Number((await page.locator(NEXT).getByRole('button').textContent())?.match(/(\d+) to fix/)?.[1] ?? 'NaN');
		const before = await count(ana);
		const writes = checkWrites(ana);
		await make.getByRole('button', { name: p.hideMine }).click();
		await expect(make).toContainText(`${p.hiddenMine} · ${p.make.not}`);
		await expect(make.getByRole('button', { name: p.showAgain })).toBeFocused();
		await expect.poll(() => count(ana)).toBe(before - 1);
		expect(await count(bo)).toBe(before);
		expect(writes).toEqual([]);
		await shot(ana, 'h04-390-hidden-mine');
		await ana.getByRole('button', { name: en.toast.undo }).click();
		await expect(make).not.toContainText(p.hiddenMine);
		await expect.poll(() => count(ana)).toBe(before);
	});

	test('H-04-AT-06: the host skips a box check for the room, a guest sees it, Undo sends hidden false', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		const bo = await world.openPhone('Bo');
		await start(alex);
		await bo.goto('/room');
		await expect(rowOf(bo, 'make').getByRole('button', { name: p.skipTonight })).toHaveCount(0);
		await expect(rowOf(bo, 'make').getByRole('button', { name: p.hideMine })).toBeVisible();

		expect((await alex.request.post('/api/room/host', { data: {} })).ok()).toBe(true);
		await alex.goto('/room');
		const make = rowOf(alex, 'make');
		const put = alex.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/api/room/checks/make/hidden'));
		await make.getByRole('button', { name: p.skipTonight }).click();
		expect((await put).postDataJSON()).toEqual({ hidden: true });
		await expect(make).toContainText(p.pill.skipped);
		// Lean: the Skipped pill says it; the row has no line.
		await expect(make.locator('p.line')).toHaveCount(0);
		await expect(rowOf(bo, 'make')).toContainText(p.pill.skipped);
		await shot(alex, 'h04-390-skipped');
		const undo = alex.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/api/room/checks/make/hidden'));
		await alex.getByRole('button', { name: en.toast.undo }).click();
		expect((await undo).postDataJSON()).toEqual({ hidden: false });
		await expect(rowOf(bo, 'make')).toContainText(p.pill.notReady);
	});

	test('H-04-AT-07: Ask the box’s admin keeps the row Not ready, adds the Asked line, and the Ask goes', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await start(page);
		await page.goto('/room');
		const make = rowOf(page, 'make');
		const ask = make.getByRole('button', { name: p.ask(en.box.adminWho()) });
		const post = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/room/checks/make/ask'));
		await ask.click();
		await post;
		await expect(toast(page).getByText(en.toast.check.asked(en.box.adminWho()))).toBeVisible();
		await expect(make).toContainText(p.pill.notReady);
		await expect(make.locator('p.line')).toHaveText(/\s· Asked the box's admin \d\d:\d\d$/);
		await expect(ask).toHaveCount(0);
	});

	test('H-04-AT-09, AT-15: under Lock everything the checks still work; tv and join offer no hide or skip', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		const di = await world.openPhone('Di');
		await start(alex);
		expect((await alex.request.post('/api/room/host', { data: {} })).ok()).toBe(true);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: true } })).ok()).toBe(true);
		await di.goto('/room');
		for (const b of await di.locator(`${CHECKS} [data-check] button`).all()) await expect(b).toBeEnabled();
		for (const id of ['tv', 'join']) {
			await expect(rowOf(alex, id).getByRole('button', { name: p.skipTonight })).toHaveCount(0);
			await expect(rowOf(di, id).getByRole('button', { name: p.hideMine })).toHaveCount(0);
		}
		const forced = await alex.request.put('/api/room/checks/join/hidden', { data: { hidden: true } });
		expect(forced.status()).toBe(403);
		await expect(rowOf(di, 'tv').getByRole('link', { name: p.open(en.host.control.screens.label) })).toHaveAttribute(
			'href',
			'/room/screens'
		);
	});

	test('H-04-AT-10: offline, rows are dashed, Ask waits and says why, Hide still works', async ({ world }) => {
		const page = await world.openPhone('Ed');
		await start(page);
		await page.goto('/room');
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		const make = rowOf(page, 'make');
		await expect(make).toHaveAttribute('data-dashed', '', { timeout: 10_000 });
		// Lean: offline adds no Last checked; the connection banner says it.
		await expect(make.locator('p.line')).toHaveText(p.make.not);
		const ask = make.getByRole('button', { name: p.ask(en.box.adminWho()) });
		await expect(ask).toBeDisabled();
		await expect(ask).toHaveAccessibleDescription(en.state.conn.wait);
		// Skip for tonight is a server write too, so it waits with the same reason.
		const skipTonight = rowOf(page, 'test').getByRole('button', { name: p.skipTonight });
		await expect(skipTonight).toBeDisabled();
		await expect(skipTonight).toHaveAccessibleDescription(en.state.conn.wait);
		await make.getByRole('button', { name: p.hideMine }).click();
		await expect(make).toContainText(p.hiddenMine);
		await shot(page, 'h04-390-offline');
		await page.context().setOffline(false);
	});

	test('H-04 split: problems first, the ready rows folded, and no "N to fix" banner', async ({ world }) => {
		const page = await world.openPhone('Fi');
		await start(page);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/room');
		await expect(page.locator(`${CHECKS} [data-check]`).first()).toBeVisible();
		await expect(page.locator(NEXT).getByRole('button')).toBeHidden();
		const fold = page.locator(`${CHECKS} details`).filter({ hasText: /^\d+ ready/ });
		// The split always folds its ready rows (the world has one): a missing fold fails, not skips.
		await expect(fold).toHaveCount(1);
		await expect(fold.locator('[data-check]').first()).toBeHidden();
		await shot(page, 'h04-1280x800');
		await page.setViewportSize({ width: 768, height: 1024 });
		await shot(page, 'h04-768x1024');
	});
});
