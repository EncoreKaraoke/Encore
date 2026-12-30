// ENC-NGW-005 on an ENCORE_FIXTURES=1 build: the Line pane's own form (wide.md §4, AT-W-16 to AT-W-19). `theo` has
// Sam's Valerie 3rd in the line; `host=me` makes Sam the host, `lock-all` is Alex's lock, `line=0` empties the line.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const PANE = '[data-region="line-pane"]';
const LABEL = `${PANE} [data-region="line-label"]`;
const pane = (page: Page) => page.locator(PANE);
const rows = (page: Page) => pane(page).locator('[data-line-row]');

async function open(page: Page, q: string, w = 1180, h = 820) {
	await page.setViewportSize({ width: w, height: h });
	await page.goto(`/?at=theo${q}`);
	await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
}

test('AT-W-16: the switch reads "Everyone N | Mine M" on one line, its counts the rows', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, '');
	const n = await rows(page).count();
	const seg = pane(page).getByRole('group', { name: en.chips.filter.label });
	const everyone = seg.getByRole('button', { name: `Everyone ${n}` });
	await expect(everyone).toHaveAttribute('aria-pressed', 'true');
	// One line: the switch is as tall as one of its buttons and its padding.
	const [box, btn] = await Promise.all([seg.boundingBox(), everyone.boundingBox()]);
	expect(box!.height).toBeLessThan(btn!.height * 1.5);
	const mine = await pane(page).locator('[data-line-row][data-mine]').count();
	await seg.getByRole('button', { name: `Mine ${mine}` }).click();
	await expect(rows(page)).toHaveCount(mine);
	// The song on stage heads Everyone, with "This round" over the first row; no visible "The line" heading.
	await seg.getByRole('button', { name: /^Everyone/ }).click();
	await expect(pane(page).locator('[data-region="line-live-song"]')).toBeVisible();
	await expect(page.locator(LABEL)).toHaveText(en.wide.thisRound);
	await expect(pane(page).locator('#ds-line')).toHaveCSS('clip-path', 'inset(50%)');
});

test('AT-W-17: the host has "Last call ◯ Lock ◯" on one row, and ⠿ ⋯ on every row', async ({ world }) => {
	const page = await world.openPhone('Sam');
	const sent: unknown[] = [];
	await page.route('**/api/room/phase', (r) => {
		sent.push(r.request().postDataJSON());
		return r.fulfill({ json: { phase: 'peak', mode: 'auto', lastCall: true } });
	});
	await open(page, '&host=me');
	const head = pane(page).locator('[data-region="line-host"]');
	const call = head.getByRole('switch', { name: en.room.phases.lastCall });
	const lock = head.getByRole('switch', { name: en.wide.lock });
	await expect(call).toHaveAttribute('aria-checked', 'false');
	await expect(lock).toHaveAttribute('aria-checked', 'false');
	const [a, b] = await Promise.all([call.boundingBox(), lock.boundingBox()]);
	expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
	const n = await rows(page).count();
	await expect(pane(page).locator('[data-line-row] button[aria-haspopup="menu"]')).toHaveCount(n);
	// Every row has its grip, but the On deck row that keeps its spot (proposal 14), which keeps the grip's space.
	const grips = await pane(page).locator('[data-line-row] [data-grip]').count();
	const kept = await pane(page).locator('[data-line-row] .ctl .slot').count();
	expect(grips + kept).toBe(n);
	expect(kept).toBeLessThanOrEqual(1);
	// The grips show without a hover, and come before ⋯.
	const row = pane(page).locator('[data-line-row]:has([data-grip])').first();
	await expect(row.locator('[data-grip]')).toHaveCSS('opacity', '1');
	const [g, m] = await Promise.all([
		row.locator('[data-grip]').boundingBox(),
		row.locator('button[aria-haspopup="menu"]').boundingBox()
	]);
	expect(g!.x).toBeLessThan(m!.x);
	await call.click();
	await expect.poll(() => sent).toEqual([{ lastCall: true }]);
});

// #6350 (r6 `.cv .t1`): beside the host's grip and ⋯, at 820 too, every title keeps to one line, cut with "…".
test('#6350: each Line title is one line beside the grip and ⋯ at 1180 and 820', async ({ world }) => {
	const page = await world.openPhone('Sam');
	for (const [w, h] of [
		[1180, 820],
		[820, 1180]
	] as const) {
		await open(page, '&host=me', w, h);
		const spread = await pane(page)
			.locator('[data-line-row] .tx > b')
			.evaluateAll((els) =>
				els.map((el) => {
					const r = document.createRange();
					r.selectNodeContents(el);
					const tops = [...r.getClientRects()].map((b) => b.top);
					return Math.max(...tops) - Math.min(...tops);
				})
			);
		expect(spread.length).toBeGreaterThan(0);
		// A second line would start a line height (over 16 px) lower.
		expect(Math.max(...spread)).toBeLessThan(8);
	}
});

test('AT-W-18: Last call, the lock and the empty line each say so over the rows', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, '&state=last-call');
	const label = page.locator(LABEL);
	// One count: the Line's label says what Discover's last-call line says (the whole line and the song on stage).
	const centre = await page.locator('.lastcall').innerText();
	const left = Number(/(\d+)/.exec(centre)?.[1]);
	expect(left).toBe((await rows(page).count()) + 1);
	await expect(label).toHaveText(en.wide.lastCall(left));
	const warn = await page.evaluate(() => {
		const el = document.createElement('i');
		el.style.color = 'var(--enc-color-status-warn-fg)';
		document.body.append(el);
		const c = getComputedStyle(el).color;
		el.remove();
		return c;
	});
	await expect(label).toHaveCSS('color', warn);
	await open(page, '&state=lock-all');
	await expect(label).toHaveText(en.wide.lockedLine('Alex'));
	// Others' rows lose their grips; your own song is still yours to move (canFor, as the server judges it).
	await expect(pane(page).locator('[data-line-row]:not([data-mine]) [data-grip]')).toHaveCount(0);
	await page.goto('/?at=theo&line=0');
	await expect(pane(page).locator('[data-region="line-live-song"]')).toBeVisible({ timeout: 15_000 });
	await expect(pane(page).getByText(en.line.empty)).toBeVisible();
	await expect(pane(page).getByRole('button', { name: en.line.findSong })).toBeVisible();
});

test('AT-W-19: a duet invite heads the Line with Decline and Accept', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, '&state=invite');
	const invite = pane(page).locator('[data-region="duet-invite-banner"]');
	await expect(invite).toContainText(en.line.invite('Priya'));
	const [inv, seg] = await Promise.all([
		invite.boundingBox(),
		pane(page).getByRole('group', { name: en.chips.filter.label }).boundingBox()
	]);
	expect(inv!.y).toBeLessThan(seg!.y + seg!.height + 40);
	const no = invite.getByRole('button', { name: en.wide.decline });
	const yes = invite.getByRole('button', { name: en.host.invite.accept });
	// Side by side, at 1180 and at 820 (the narrowest pane), never stacked.
	for (const size of [null, { width: 820, height: 1180 }]) {
		if (size) await page.setViewportSize(size);
		const [n, y] = await Promise.all([no.boundingBox(), yes.boundingBox()]);
		expect(n!.y).toBe(y!.y);
		expect(n!.height).toBe(y!.height);
		expect(n!.x + n!.width).toBeLessThanOrEqual(y!.x);
	}
	await no.click();
	await expect(page.locator('[data-region="toast"]')).toContainText('Priya');
});

test('under 37.5em the drawer keeps its Line: the heading shows and no host row', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/line?at=theo&host=me');
	await expect(page.locator('#ds-line')).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-region="line-host"]')).toHaveCount(0);
	await expect(page.locator('[data-region="line-label"]')).toHaveCount(0);
});

// The PR's frames: WIDE_LINE_SHOTS=<dir> writes them at wide.md's two shot sizes; any other run skips this.
test('frames: rest, host, invite, last call, locked and empty at 1180 × 820 and 820 × 1180', async ({ world }) => {
	const dir = process.env.WIDE_LINE_SHOTS;
	test.skip(!dir, 'WIDE_LINE_SHOTS not set');
	const page = await world.openPhone('Sam');
	for (const [w, h] of [
		[1180, 820],
		[820, 1180]
	] as const)
		for (const [name, q] of [
			['rest', ''],
			['host', '&host=me'],
			['invite', '&state=invite'],
			['lastcall', '&state=last-call'],
			['linelocked', '&state=lock-all'],
			['lineempty', '&line=0']
		] as const) {
			await page.setViewportSize({ width: w, height: h });
			await page.goto(`/?at=theo${q}`);
			await expect(pane(page)).toBeVisible({ timeout: 15_000 });
			await page.waitForLoadState('networkidle');
			await page.screenshot({ path: `${dir}/${name}-${w}.png`, animations: 'disabled' });
		}
});
