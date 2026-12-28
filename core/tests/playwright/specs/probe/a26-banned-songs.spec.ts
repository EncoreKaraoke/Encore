// A-26 Banned songs (#2282) on a real build, on a real core: the locked built-in row, ban by search and Remove with
// Undo, the phone's lines, their limits, the gate and offline. shortcut: AT-08 (the guest's popup) is G-06's, in the
// shame-search and shame-crate probes; AT-11's sweep runs in the quality project.
import type { Browser, Locator, Page, Request } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { toast } from '../../world/toast';
import { hitExtent, shotWithSwitchHits } from '../../world/hit';
import { DEFAULT_SHAME_PHRASES } from '$lib/contract';
import { t } from '$lib/copy/en-admin';
import { en } from '$lib/copy/en';

const b = t.admin.banned;
const SHOTS = process.env.ADMIN_SHOTS;
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 800 };
const API = '/api/admin/banned-songs';
const LINES = '/api/admin/shame-phrases';

test.use({
	demoLibrary: [
		[
			...DEMO_LIBRARY,
			{ file: 'Neil Diamond - Sweet Caroline.wav', seconds: 8, hz: [246.94, 311.13, 369.99] },
			{ file: 'Oasis - Wonderwall.wav', seconds: 8, hz: [220, 277.18, 329.63] }
		],
		{ scope: 'test' }
	]
});

async function admin(world: World, browser: Browser, viewport = PHONE): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	const page = await context.newPage();
	await world.becomeHost(page);
	return page;
}
/** The page's own writes to D-49's admin endpoints, as `METHOD path`. */
function writes(page: Page): string[] {
	const out: string[] = [];
	page.on('request', (r: Request) => {
		const path = new URL(r.url()).pathname;
		if (r.method() !== 'GET' && (path.startsWith(API) || path.startsWith(LINES))) out.push(`${r.method()} ${path}`);
	});
	return out;
}
/** Centred first: at 390 the fixed dock covers the page's foot, where scrolling into view leaves a control. */
async function tap(target: Locator) {
	await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
	await target.click();
}
const lineRows = (page: Page) =>
	page.locator('.setgrp', { has: page.getByRole('heading', { name: b.lines.group }) }).locator('li');

test('A-26-AT-01, AT-02: Sweet Caroline is first, banned and kept; the empty state; the 8 default lines', async ({
	world,
	browser
}) => {
	const page = await admin(world, browser);
	await page.goto('/admin/banned-songs');
	const first = page.locator('[data-ban]').first();
	await expect(first).toContainText('Sweet Caroline · Neil Diamond');
	await expect(first).toContainText(b.builtinSub);
	// #3881: the chip Built in, as the sheet's.
	await expect(first).toContainText(b.builtin);
	// #3583: its one control is Allow, off by default.
	const allow = first.getByRole('switch', { name: b.allowLabel('Sweet Caroline') });
	await expect(allow).not.toBeChecked();
	await expect(first.getByRole('button')).toHaveCount(0);
	// #3724: the switch draws 32 × 18, and its hit area is at least the tap floor, phone and laptop.
	for (const vp of [PHONE, LAPTOP]) {
		await page.setViewportSize(vp);
		const { drawn, hit, tapMin } = await hitExtent(allow);
		expect([drawn.w, drawn.h], `drawn @${vp.width}`).toEqual([32, 18]);
		expect(Math.min(hit.w, hit.h), `hit ${hit.w} × ${hit.h} @${vp.width}`).toBeGreaterThanOrEqual(tapMin);
		if (SHOTS) await shotWithSwitchHits(page, join(SHOTS, `a26-hit-${vp.width}.png`));
	}
	await page.setViewportSize(PHONE);
	// #4896 (DL-BLD-83): "else", since the card sits under the built-in row.
	await expect(page.getByText(b.empty)).toHaveText('Nothing else banned. Brave.');
	await expect(lineRows(page).locator('.tx')).toHaveText([...DEFAULT_SHAME_PHRASES]);
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a26-banned-p390.png'), fullPage: true });

	const del = await page.request.delete(`${API}/${encodeURIComponent('sweet caroline|neil diamond')}`);
	expect(del.status()).toBe(403);
	expect((await del.json()).code).toBe('forbidden');
	await page.reload();
	await expect(page.locator('[data-ban]').first()).toContainText('Sweet Caroline');
});

test('#4905: a Ban answered `duplicate` (banned since the results came) shows Banned, with no toast', async ({
	world,
	browser
}) => {
	test.setTimeout(120_000);
	await world.awaitDemoTrack('Wonderwall');
	const page = await admin(world, browser, LAPTOP);
	await page.goto('/admin/banned-songs');
	await page.getByRole('button', { name: b.add }).click();
	const sheet = page.getByRole('dialog', { name: b.add });
	await sheet.getByRole('textbox', { name: b.search.placeholder }).fill('wonder');
	const ban = sheet.getByRole('button', { name: b.banLabel('Wonderwall', 'Oasis') });
	await expect(ban).toBeVisible();
	// Another admin tab bans it first.
	expect((await page.request.post(API, { data: { title: 'Wonderwall', artist: 'Oasis' } })).status()).toBe(200);
	const answered = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === API);
	await ban.click();
	expect((await (await answered).json()).code).toBe('duplicate');
	await expect(sheet.locator('li', { hasText: 'Wonderwall' })).toContainText(b.banned);
	await expect(toast(page).getByText(b.toast.banned('Wonderwall'))).toHaveCount(0);
	// The box is shared with the tests after this one.
	expect((await page.request.delete(`${API}/${encodeURIComponent('wonderwall|oasis')}`)).status()).toBe(200);
});

test('A-26-AT-03, AT-04, AT-05: ban by search, Built in in the sheet, Remove and Undo', async ({ world, browser }) => {
	test.setTimeout(120_000);
	await world.awaitDemoTrack('Wonderwall');
	await world.awaitDemoTrack('Sweet Caroline');
	const page = await admin(world, browser, LAPTOP);
	const sent = writes(page);
	await page.goto('/admin/banned-songs');
	await page.getByRole('button', { name: b.add }).click();
	const sheet = page.getByRole('dialog', { name: b.add });
	const field = sheet.getByRole('textbox', { name: b.search.placeholder });

	// AT-04: the built-in song shows Built in and no Ban.
	await field.fill('sweet');
	const caroline = sheet.locator('li', { hasText: 'Sweet Caroline' });
	await expect(caroline).toContainText(b.builtin);
	await expect(caroline.getByRole('button')).toHaveCount(0);

	// AT-03: one POST { mediaId }, the button turns Banned, the list gains the row.
	await field.fill('wonder');
	const posted = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === API);
	await sheet.getByRole('button', { name: b.banLabel('Wonderwall', 'Oasis') }).click();
	expect(Object.keys((await posted).postDataJSON())).toEqual(['mediaId']);
	await expect(sheet.locator('li', { hasText: 'Wonderwall' })).toContainText(b.banned);
	await expect(toast(page).getByText(b.toast.banned('Wonderwall'))).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-ban]').nth(1)).toContainText('Wonderwall');
	await expect(page.getByText(b.empty)).toHaveCount(0);
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a26-banned-w1280.png'), fullPage: true });

	// AT-05: one DELETE, the row leaves; Undo POSTs the title and artist back.
	sent.length = 0;
	await page.getByRole('button', { name: b.remove('Wonderwall', 'Oasis') }).click();
	await expect(page.locator('[data-ban]')).toHaveCount(1);
	await expect(page.getByRole('button', { name: b.add })).toBeFocused();
	const undo = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === API);
	await page
		.locator('[data-sonner-toast]', { hasText: b.toast.allowed('Wonderwall') })
		.getByRole('button', { name: t.admin.library.undo })
		.click();
	expect((await undo).postDataJSON()).toEqual({ title: 'Wonderwall', artist: 'Oasis' });
	await expect(page.locator('[data-ban]').nth(1)).toContainText('Wonderwall');
	expect(sent.filter((w) => w.startsWith('DELETE'))).toHaveLength(1);
});

test('A-26-AT-06, AT-07: add and remove lines, the last one stays, back to the defaults; the limits', async ({
	world,
	browser
}) => {
	const page = await admin(world, browser);
	await page.goto('/admin/banned-songs');
	const put = () => page.waitForRequest((r) => r.method() === 'PUT' && new URL(r.url()).pathname === LINES);

	const added = put();
	await page.getByRole('textbox', { name: b.lines.label }).fill('Not on my watch.');
	await tap(page.getByRole('button', { name: b.lines.add }));
	expect((await added).postDataJSON().phrases).toHaveLength(9);
	await expect(lineRows(page)).toHaveCount(9);

	const removed = put();
	await tap(page.getByRole('button', { name: b.lines.removeLine('Not on my watch.') }));
	expect((await removed).postDataJSON().phrases).toHaveLength(8);
	await expect(lineRows(page)).toHaveCount(8);

	// Down to one: its Remove is disabled with the reason.
	expect((await page.request.put(LINES, { data: { phrases: ['Only me.'] } })).status()).toBe(200);
	await page.reload();
	await expect(page.getByRole('button', { name: b.lines.removeLine('Only me.') })).toBeDisabled();
	await expect(page.getByText(b.lines.lastOne)).toBeVisible();

	const reset = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === `${LINES}/reset`);
	await tap(page.getByRole('button', { name: b.lines.reset }));
	const confirm = page.getByRole('alertdialog', { name: b.lines.resetConfirm.title });
	await confirm.getByRole('button', { name: b.lines.resetConfirm.yes }).click();
	await reset;
	await expect(lineRows(page)).toHaveCount(8);

	// AT-07: 61 characters can't be typed; a crafted PUT is refused with the index.
	const input = page.getByRole('textbox', { name: b.lines.label });
	await input.fill('x'.repeat(61));
	await expect(input).toHaveValue('x'.repeat(60));
	const bad = await page.request.put(LINES, { data: { phrases: ['ok', 'x'.repeat(61)] } });
	expect(bad.status()).toBe(400);
	const body = await bad.json();
	expect(body.code).toBe('bad_request');
	expect(Number(body.detail.index)).toBe(1);
});

test('#3583: Allow Sweet Caroline lets a guest search and add it with no popup; off bans it again', async ({
	world,
	browser
}) => {
	test.setTimeout(120_000);
	await world.awaitDemoTrack('Sweet Caroline');
	const page = await admin(world, browser);
	const sent = writes(page);
	await page.goto('/admin/banned-songs');
	const allow = page.getByRole('switch', { name: b.allowLabel('Sweet Caroline') });
	await tap(allow);
	await expect(allow).toBeChecked();
	await expect(page.locator('[data-ban]').first()).toContainText(b.builtinAllowedSub);
	expect(sent).toEqual([`PUT ${API}/builtin`]);
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a26-builtin-allowed-p390.png'), fullPage: true });

	const sam = await world.openPhone('Sam');
	await sam.setViewportSize(PHONE);
	await sam.goto('/search');
	const field = sam.getByRole('searchbox', { name: en.search.placeholder });
	const popup = sam.getByRole('alertdialog');
	// ENC-NGSR-002: a phone's result is a flat row; allowed, it's a ready one, whose Add shows under the keyboard.
	const row = sam.locator('[data-region="search-results"] [data-song-row]').filter({ hasText: 'Sweet Caroline' });
	await field.fill('sweet caroline');
	await field.press('Enter');
	await expect(row).toHaveCount(1, { timeout: 10_000 });
	await expect(row).toHaveAttribute('data-status', 'ready');
	await row.getByRole('button', { name: /^Add / }).press('Enter');
	// G-05's toast with the place in the line, and no popup.
	await expect(sam.locator('[data-sonner-toast]')).toBeVisible({ timeout: 10_000 });
	await sam.waitForTimeout(1_000);
	await expect(popup).toHaveCount(0);
	if (SHOTS) await sam.screenshot({ path: join(SHOTS, 'search-builtin-allowed-p390.png') });

	// Off again: the same search settles on it and the popup opens.
	await page.reload();
	await tap(allow);
	await expect(allow).not.toBeChecked();
	await sam.goto('/search');
	await field.fill('sweet caroline');
	await field.press('Enter');
	await expect(popup).toBeVisible({ timeout: 10_000 });
});

test('A-26-AT-09: signed out to sign-in, the endpoints 401, a guest 403', async ({ world, browser }) => {
	const out = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await out.goto('/admin/banned-songs');
	await expect(out).toHaveURL(/\/admin\/sign-in\?next=%2Fadmin%2Fbanned-songs/);
	expect((await out.request.get(API)).status()).toBe(401);
	expect((await out.request.put(LINES, { data: { phrases: ['a'] } })).status()).toBe(401);
	const guest = await world.openPhone('Ana');
	const res = await guest.request.get(API);
	expect(res.status()).toBe(403);
	expect((await res.json()).code).toBe('admin_only');
});

test('A-26-AT-10: offline, every control is off with the reason and nothing is sent', async ({ world, browser }) => {
	const page = await admin(world, browser);
	const sent = writes(page);
	await page.goto('/admin/banned-songs');
	await expect(page.getByRole('button', { name: b.add })).toBeEnabled();
	await page.context().setOffline(true);
	// The banner's title in its status region: lean, each control's reason is the same word.
	await expect(
		page.locator('[data-region="admin-conn-banner"]').getByText(t.admin.conn.title, { exact: true })
	).toBeVisible({
		timeout: 10_000
	});
	await expect(page.getByRole('button', { name: b.add })).toBeDisabled();
	await expect(page.getByRole('button', { name: b.lines.add })).toBeDisabled();
	await expect(page.getByRole('button', { name: b.lines.reset })).toBeDisabled();
	await expect(page.getByRole('textbox', { name: b.lines.label })).toBeDisabled();
	const allow = page.getByRole('switch', { name: b.allowLabel('Sweet Caroline') });
	await expect(allow).toBeDisabled();
	// DL-BLD-312: a tap says why (the S-01 toast) and moves nothing.
	await allow.click({ force: true });
	await expect(page.locator('[data-sonner-toast]').getByText(t.admin.conn.disabled, { exact: true })).toBeVisible();
	await expect(allow).toHaveAttribute('aria-checked', 'false');
	await page.context().setOffline(false);
	expect(sent).toEqual([]);
});
