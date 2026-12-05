// ENC-ROOM-404 (C-04 TV look: lyrics; D-44): /room/tv/lyrics on a real build, previewed (DL-BLD-58), in a real room.
// shortcut: no fixtures run in this build, so AT-02's quality matrix and AT-04's parity land with the fixture-backed
// screens; AT-06 answers the PUT with a 500 here rather than through `?state=save-fails`.
import type { Page } from '@playwright/test';
import { en } from '$lib/copy/en';
import { test, expect } from '../../world/fixtures';

const PAGE = '[data-screen="C-04"]';
const k = en.room.tvLyrics;
const group = (page: Page, name: string) => page.locator(PAGE).getByRole('group', { name });
const option = (page: Page, row: string, name: string) => group(page, row).getByRole('radio', { name });
const picture = (page: Page, name: string) =>
	group(page, k.styleHead).getByRole('button', { name: new RegExp(`^${name}`) });
const rowOf = (page: Page, name: string) =>
	page.locator(PAGE).locator('.setr', { has: page.getByRole('group', { name }) });
const lyricsOf = async (page: Page) =>
	((await (await page.request.get('/api/room/settings')).json()) as { data: { tvLyrics: Record<string, unknown> } })
		.data.tvLyrics;
const shot = async (page: Page, name: string) => {
	const dir = process.env.LYRICS_SHOTS;
	if (!dir) return;
	await page.evaluate(async () => {
		await document.fonts.load('700 1em "Encore Sign"');
		await document.fonts.ready;
	});
	await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

async function openLyrics(page: Page): Promise<void> {
	await page.goto('/room/tv/lyrics');
	await expect(page.getByRole('heading', { level: 1, name: 'TV look: lyrics' })).toBeVisible();
	await expect(page.locator(`${PAGE} [data-region="tv-preview"] figure`)).toBeVisible();
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('C-04-AT-01: at 320 t130 the preview and Fill in colour are in view; a new room reads its defaults', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openLyrics(sam);
		await sam.setViewportSize({ width: 320, height: 568 });
		await sam.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await sam.evaluate(() => scrollTo(0, 0));
		await expect(sam.locator(`${PAGE} [data-region="tv-preview"]`)).toBeInViewport({ ratio: 1 });
		await expect(picture(sam, k.style.fill)).toBeInViewport();
		// A new room is at D-44's defaults (#2714), and the pressed options are the room's own values.
		const lyr = await lyricsOf(sam);
		expect(lyr).toEqual({ style: 'fill', size: 'bigger', font: 'sign', caps: 'as', lines: '1', nudge: 0 });
		const STYLE = { fill: k.style.fill, bounce: k.style.bounce, line: k.style.line } as const;
		const LINES = { '0': k.lines.none, '1': k.lines.one, '2': k.lines.two } as const;
		await expect(picture(sam, STYLE[lyr.style as keyof typeof STYLE])).toHaveAttribute('aria-pressed', 'true');
		await expect(option(sam, k.size.label, k.size[lyr.size as 'big' | 'bigger' | 'huge'])).toHaveAttribute(
			'aria-checked',
			'true'
		);
		await expect(option(sam, k.font.label, k.font[lyr.font as 'sign' | 'plain'])).toHaveAttribute(
			'aria-checked',
			'true'
		);
		await expect(option(sam, k.caps.label, k.caps[lyr.caps as 'as' | 'caps'])).toHaveAttribute('aria-checked', 'true');
		await expect(option(sam, k.lines.label, LINES[lyr.lines as keyof typeof LINES])).toHaveAttribute(
			'aria-checked',
			'true'
		);
		await shot(sam, 'c04-default-320-130');
	});

	test('C-04-AT-05: Whole line saves { tvLyrics: { style } }, the preview and Saved follow, another phone sees it', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		await openLyrics(sam);
		await openLyrics(jo);
		const put = sam.waitForRequest((r) => r.url().endsWith('/api/room/settings') && r.method() === 'PUT');
		await picture(sam, k.style.line).click();
		expect((await put).postDataJSON()).toEqual({ patch: { tvLyrics: { style: 'line' } } });
		await expect(picture(sam, k.style.line)).toHaveAttribute('aria-pressed', 'true');
		await expect(sam.locator(`${PAGE} figure`)).toHaveAttribute('data-style', 'line');
		await expect(sam.locator(PAGE).getByRole('status').filter({ hasText: en.room.behind.savedOnTv })).toBeVisible();
		await expect(picture(jo, k.style.line)).toHaveAttribute('aria-pressed', 'true');
		await expect.poll(async () => (await lyricsOf(sam)).style).toBe('line');
		await shot(sam, 'c04-saved-390');
		// A segmented row writes its own field only, and the preview follows.
		await option(sam, k.caps.label, k.caps.caps).click();
		await expect.poll(async () => (await lyricsOf(sam)).caps).toBe('caps');
		await expect(sam.locator(`${PAGE} figure p.now`)).toHaveText(en.room.tvPreview.lines[1].toUpperCase());
		expect((await lyricsOf(sam)).style).toBe('line');
	});

	test('C-04-AT-06 (no fixture): a 500 rolls Huge back to Bigger with Couldn’t save', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openLyrics(sam);
		await sam.route('**/api/room/settings', (route) =>
			route.request().method() === 'PUT'
				? route.fulfill({
						status: 500,
						contentType: 'application/json',
						body: JSON.stringify({ ok: false, code: 'internal', retryable: true })
					})
				: route.continue()
		);
		await option(sam, k.size.label, k.size.huge).click();
		await expect(rowOf(sam, k.size.label).getByRole('alert')).toContainText("Couldn't save");
		await expect(option(sam, k.size.label, k.size.bigger)).toHaveAttribute('aria-checked', 'true');
		await sam.unroute('**/api/room/settings');
		expect((await lyricsOf(sam)).size).toBe('bigger');
	});

	test('C-04-AT-09: the stepper moves the words by 0.1 s, reads +0.3 s, and stops at +1.0', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openLyrics(sam);
		const later = sam.locator(PAGE).getByRole('button', { name: k.later });
		const value = rowOf(sam, k.timing).locator('output');
		// Each tap waits for the room's value to show, as a person does before the next.
		const tap = async (i: number) => {
			await later.click();
			await expect.poll(async () => (await lyricsOf(sam)).nudge).toBeCloseTo(i / 10, 5);
			await expect(value).toHaveText(`+${(i / 10).toFixed(1)} s`);
			await expect(sam.locator(PAGE).getByText(k.laterBy((i / 10).toFixed(1)))).toBeVisible();
		};
		for (let i = 1; i <= 3; i++) await tap(i);
		for (let i = 4; i <= 10; i++) await tap(i);
		await expect(later).toBeDisabled();
		await expect(sam.locator(PAGE)).toContainText('+1.0 s');
	});

	test('C-04-AT-03: /room → TV look: lyrics → a change → Back is /room, Forward returns', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await sam
			.getByRole('link', { name: /^TV look: lyrics/ })
			.first()
			.click();
		await expect(sam).toHaveURL(/\/room\/tv\/lyrics$/);
		await picture(sam, k.style.bounce).click();
		await expect.poll(async () => (await lyricsOf(sam)).style).toBe('bounce');
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await sam.goForward();
		await expect(sam).toHaveURL(/\/room\/tv\/lyrics$/);
	});

	test('C-04-AT-07: locked, the plate is first and every picture and option is off; a forced PUT is 403', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['settings'], all: false } })).ok()).toBe(
			true
		);
		const sam = await world.openPhone('Sam');
		await openLyrics(sam);
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toBeVisible();
		for (const name of [k.style.fill, k.style.bounce, k.style.line]) await expect(picture(sam, name)).toBeDisabled();
		for (const o of await group(sam, k.size.label).getByRole('radio').all()) await expect(o).toBeDisabled();
		await expect(sam.locator(PAGE).getByRole('button', { name: k.later })).toBeDisabled();
		await shot(sam, 'c04-locked-390');
		const forced = await sam.request.put('/api/room/settings', { data: { patch: { tvLyrics: { size: 'huge' } } } });
		expect(forced.status()).toBe(403);
	});

	test('C-04-AT-08: offline, every control is off and nothing is sent', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openLyrics(sam);
		await sam.context().setOffline(true);
		await expect(picture(sam, k.style.line)).toBeDisabled({ timeout: 15_000 });
		await expect(sam.getByText("Changes wait until you're back.").first()).toBeVisible();
		for (const o of await group(sam, k.font.label).getByRole('radio').all()) await expect(o).toBeDisabled();
		await sam.context().setOffline(false);
		await expect(picture(sam, k.style.line)).toBeEnabled({ timeout: 20_000 });
	});

	test('C-04-AT-10: at 1280 the area list sits beside the page with TV look: lyrics current, and no Back', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openLyrics(sam);
		await sam.setViewportSize({ width: 1280, height: 800 });
		const areas = sam.locator(`${PAGE} [data-region="room-areas"]`);
		await expect(areas).toBeVisible();
		await expect(areas.locator('[aria-current="page"]')).toContainText('TV look: lyrics');
		await expect(sam.locator('[data-region="room-head"]').getByRole('button', { name: 'Back' })).toBeHidden();
		await shot(sam, 'c04-split-1280');
	});

	test('C-04-AT-11: under reduced motion, a save runs no animation over 1 ms', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await openLyrics(sam);
		await picture(sam, k.style.bounce).click();
		const ms = await sam.evaluate(() =>
			document
				.getAnimations()
				.map((a) => a.effect?.getTiming())
				.filter((x) => x && x.iterations !== Infinity)
				.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
		);
		expect(ms.filter((m) => m > 1)).toEqual([]);
	});

	test('C-SET-01: a quick Fill → Bounce → Line keeps Line pressed while both room updates land (SaveHold)', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		// The socket's messages to Sam wait while both picks save, then arrive in order: Bounce's update, then Line's.
		const held: (string | Buffer)[] = [];
		let holding = false;
		let toPhone: (m: string | Buffer) => void = () => {};
		await sam.routeWebSocket(/\/ws/, (ws) => {
			const server = ws.connectToServer();
			ws.onMessage((m) => server.send(m));
			toPhone = (m) => ws.send(m);
			server.onMessage((m) => {
				if (holding) held.push(m);
				else ws.send(m);
			});
		});
		await openLyrics(sam);
		await expect(picture(sam, k.style.fill)).toHaveAttribute('aria-pressed', 'true');
		// Every pressed picture the page shows, from here on, in order.
		await sam.evaluate(() => {
			const w = window as unknown as { pressed: string[] };
			w.pressed = [];
			const pics = document.querySelector('[data-screen="C-04"] .pics')!;
			const note = () => {
				const on = pics.querySelector('[aria-pressed="true"]')?.getAttribute('data-value') ?? '';
				if (w.pressed.at(-1) !== on) w.pressed.push(on);
			};
			new MutationObserver(note).observe(pics, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
		});
		holding = true;
		const puts: Promise<unknown>[] = [];
		sam.on('response', (r) => {
			if (r.url().endsWith('/api/room/settings') && r.request().method() === 'PUT') puts.push(r.finished());
		});
		await picture(sam, k.style.bounce).click();
		await expect.poll(() => puts.length).toBe(1);
		await Promise.all(puts);
		// Past the server's 250 ms coalescing, so Bounce's room update is its own message.
		await expect.poll(() => held.length, { timeout: 5_000 }).toBeGreaterThan(0);
		const bounceMessages = held.length;
		await picture(sam, k.style.line).click();
		await expect.poll(() => puts.length).toBe(2);
		await Promise.all(puts);
		expect((await lyricsOf(sam)).style).toBe('line');
		await expect.poll(() => held.length, { timeout: 5_000 }).toBeGreaterThan(bounceMessages);
		// Bounce's update lands first and alone, then Line's.
		for (const m of held.splice(0, bounceMessages)) toPhone(m);
		await sam.waitForTimeout(400);
		holding = false;
		for (const m of held.splice(0)) toPhone(m);
		await sam.waitForTimeout(800);
		await expect(picture(sam, k.style.line)).toHaveAttribute('aria-pressed', 'true');
		// Bounce, then Line, and never Bounce (or Fill) again after Line.
		const seen = await sam.evaluate(() => (window as unknown as { pressed: string[] }).pressed);
		expect(seen).toEqual(['bounce', 'line']);
	});
});
