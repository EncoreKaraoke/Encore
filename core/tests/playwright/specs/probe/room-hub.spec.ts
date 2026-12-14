// C-01 Room settings on a real build, previewed (DL-BLD-58): quality at every size (AT-02), the host card's three
// variants (AT-05), locked area rows that still open (AT-07), End the night, Feature a crate and Show the night locked
// (AT-08), history (AT-03), the split view (AT-09), keyboard order (AT-10), offline (AT-11), reduced motion (AT-12),
// and Take host opening C-22 over the hub. AT-01 is h04-checklist.spec's H-04-AT-01; the checklist itself is that spec.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { quality, setBigText, watchQuality } from '../../../parity/quality';

const CARD = '[data-region="host-card"]';
const HUB = '[data-region="room-hub-areas"]';
const CHECKS = '[data-region="checks"]';
const row = (page: Page, name: string) => page.locator(HUB).getByRole('link', { name: new RegExp(`^${name}`) });
const title = (page: Page) => page.locator('[data-region="room-head"] h1');

/** This phone's G-35 settings, in its `enc-device` record, from the next load on (app.html's pre-paint script). */
const prefs = (page: Page, p: { textSize?: 130; reduceMotion?: true }) =>
	page.addInitScript((patch) => {
		const old = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as Record<string, unknown>;
		localStorage.setItem('enc-device', JSON.stringify({ ...old, ...patch, v: 1 }));
	}, p);

/** The heights of what `sel` draws: the split view hides the in-page area list (AT-09), so a hidden row has none. */
const heights = (page: Page, sel: string) =>
	page.locator(sel).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height).filter((h) => h > 0));

async function start(page: Page): Promise<void> {
	expect([200, 409]).toContain((await page.request.post('/api/room/start', { data: {} })).status());
}

async function lock(alex: Page, locks: string[], all = false): Promise<void> {
	expect((await alex.request.post('/api/room/host')).status()).toBe(200);
	expect((await alex.request.put('/api/room/host/locks', { data: { locks, all } })).ok()).toBe(true);
}

test.describe('previewed', () => {
	test('C-01-AT-05: no host, then Alex the host with skip locked, then everything locked; the host sees a link', async ({
		world
	}) => {
		const ana = await world.openPhone('Ana');
		const alex = await world.openPhone('Alex');
		await ana.setViewportSize({ width: 390, height: 844 });
		await ana.goto('/room');
		await expect(ana.locator(CARD)).toContainText(en.room.hostCard.noneTitle);
		await expect(ana.locator(CARD).getByRole('button', { name: en.host.take.yes })).toBeVisible();

		await lock(alex, ['skip']);
		await expect(ana.locator(CARD)).toContainText('Alex is the host');
		await expect(ana.locator(CARD)).toContainText('Locked: skip');
		await expect(ana.locator(CARD).getByRole('button', { name: 'Ask Alex' })).toBeVisible();
		await ana.locator(CARD).getByRole('button', { name: 'Ask Alex' }).click();
		await expect(ana.locator('[data-sonner-toast]').getByText(/^Asked Alex\./)).toBeVisible();

		await lock(alex, [], true);
		await expect(ana.locator(CARD)).toContainText(en.host.locked.allPlate);

		await alex.goto('/room');
		const me = alex.locator(CARD);
		await expect(me).toHaveAttribute('href', '/room/host');
		await expect(me).toHaveAccessibleName(/^You're the host/);
	});

	// AT-02 on the three hubs its fixtures name, as real rooms: no host (`?at=theo`), Alex the host with Skip locked
	// (`?at=duet`), and this phone the host (`host=me`).
	for (const [name, width, height] of [
		['p320', 320, 640],
		['p390', 390, 844],
		['t768', 768, 1024],
		['w1280', 1280, 800]
	] as const)
		test(`C-01-AT-02 at ${name}: quality(page) on each hub, t100 and t130; area rows ≥ 64 px, host-card buttons ≥ 44 px`, async ({
			world
		}) => {
			const ana = await world.openPhone('Ana');
			const alex = await world.openPhone('Alex');
			await ana.setViewportSize({ width, height });
			await alex.setViewportSize({ width, height });
			await watchQuality(ana);
			await watchQuality(alex);
			// The wide shell's own brand, as the other wide quality runs allow it.
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			// The last field: whether the card has a button (Take host, Ask Alex); yours is a link to Host controls.
			const hubs: [string, Page, () => Promise<void>, boolean][] = [
				['no host', ana, async () => {}, true],
				['Alex the host, Skip locked', ana, () => lock(alex, ['skip']), true],
				["you're the host", alex, async () => {}, false]
			];
			for (const [hub, page, arrange, hasButton] of hubs) {
				await arrange();
				for (const big of [false, true]) {
					await page.goto('/room');
					await expect(page.locator(CARD)).toBeVisible();
					await setBigText(page, big);
					const at = `${hub}, t${big ? 130 : 100}`;
					expect(await quality(page, opts), `${at}: quality`).toEqual([]);
					// Non-empty, so the height checks can't pass on nothing: the split view still draws Tonight's moments.
					const rows = await heights(page, `${HUB} :is(a, button)`);
					expect(rows.length, `${at}: area rows drawn`).toBeGreaterThan(0);
					for (const h of rows) expect(h, `${at}: an area row`).toBeGreaterThanOrEqual(64);
					// The prototype's `btn mini`, `size.tap-min` (owner ruling, Dec 7).
					const buttons = await heights(page, `${CARD} button`);
					expect(buttons.length > 0, `${at}: host-card buttons drawn`).toBe(hasButton);
					for (const h of buttons) expect(h, `${at}: a host-card button`).toBeGreaterThanOrEqual(44);
				}
			}
		});

	test('C-01-AT-07, AT-08: locked rows say Locked and still open; End the night and Feature a crate locked open C-24', async ({
		world
	}) => {
		const ana = await world.openPhone('Bo');
		const alex = await world.openPhone('Alex');
		await lock(alex, ['skip', 'settings', 'night', 'crates']);
		await ana.setViewportSize({ width: 390, height: 844 });
		await ana.goto('/room');
		const a = en.room.areas;
		for (const name of [en.room.turns.title, a.lyrics, en.room.behind.title, a.onScreen, a.sound]) {
			await expect(row(ana, name)).toContainText(en.host.locked.tag);
		}
		await expect(row(ana, en.room.turns.title)).toHaveAttribute('href', '/room/turns');
		await expect(row(ana, en.host.control.people.label)).toContainText('here');
		await expect(row(ana, en.host.control.people.label)).not.toContainText(en.host.locked.tag);

		const length = await ana.evaluate(() => history.length);
		await ana
			.locator(HUB)
			.getByRole('button', { name: new RegExp(`^${en.host.control.night.label}`) })
			.click();
		const sheet = ana.locator('[data-region="locked"]');
		await expect(sheet).toContainText('End the night is locked');
		expect(await ana.evaluate(() => history.length)).toBe(length);
		await ana.keyboard.press('Escape');
		await expect(sheet).toBeHidden();

		await row(ana, en.crate.feature.title).click();
		await expect(ana.getByRole('dialog', { name: en.host.locked.title(en.host.control.crates.label) })).toBeVisible();
	});

	// D-17 in Tonight's moments: before any song it waits and says why; behind the host's `night` lock it is C-24.
	// Its tap and T-11 are tv-tonight.spec.
	test('C-01: Show the night waits for the first song, and the night lock shows C-24', async ({ world }) => {
		const ana = await world.openPhone('Flo');
		const alex = await world.openPhone('Alex');
		await ana.setViewportSize({ width: 390, height: 844 });
		await ana.goto('/room');
		const a = en.room.areas;
		const show = ana.locator(HUB).getByRole('button', { name: new RegExp(`^${a.showNight}`) });
		await expect(show).toBeDisabled();
		await expect(show).toContainText(a.showNightEmpty);

		await lock(alex, ['night']);
		await ana
			.locator(HUB)
			.getByRole('button', { name: new RegExp(`^${a.showNight}`) })
			.click();
		await expect(ana.locator('[data-region="locked"]')).toContainText('Show the night is locked');
	});

	// The shell's offline fieldset (C-04 §3.1; the #2595 review): room actions wait, the area rows still open.
	test('C-01-AT-11: offline, S-01 shows, every check row is dashed, room actions wait, areas open', async ({
		world
	}) => {
		const page = await world.openPhone('Ed');
		await start(page);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/room');
		const take = page.locator(CARD).getByRole('button', { name: en.host.take.yes });
		await expect(take).toBeEnabled();
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		// S-01 §3, as the prototype: the banner is the page body's first plate, under the title row, not above the page.
		const banner = page.locator('[data-region="room-body"] > [data-region="conn-banner"]:first-child');
		await expect(banner).toContainText(en.state.conn.chip, { timeout: 15_000 });
		await expect(page.locator('[data-region="banner"]')).toHaveCount(0);
		await expect(take).toBeDisabled();
		await expect(
			page.locator(HUB).getByRole('button', { name: new RegExp(`^${en.host.control.night.label}`) })
		).toBeDisabled();
		const rows = page.locator(`${CHECKS} [data-check]`);
		expect(await rows.count()).toBeGreaterThan(0);
		// Every row is dashed; lean, offline adds no line of its own (the banner says it).
		for (const r of await rows.all()) await expect(r).toHaveAttribute('data-dashed', '');
		await expect(page.locator(CHECKS)).not.toContainText('Last checked');
		await row(page, en.room.turns.title).click();
		await expect(page).toHaveURL(/\/room\/turns$/);
		await page.context().setOffline(false);
		await page.goBack();
		await expect(take).toBeEnabled({ timeout: 10_000 });
	});

	// AT-03: Back walks the pushes in order, Forward replays them; the header ‹ on a page reached from /you goes back.
	test('C-01-AT-03: Discover, You, Room settings, Turns: Back three times, Forward twice; ‹ adds no entry', async ({
		world
	}) => {
		const page = await world.openPhone('Gus');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/');
		await page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first().click();
		await expect(page).toHaveURL(/\/you$/);
		await page.getByRole('link', { name: new RegExp(`^${en.room.hub.title}`) }).click();
		await expect(page).toHaveURL(/\/room$/);
		await row(page, en.room.turns.title).click();
		await expect(page).toHaveURL(/\/room\/turns$/);
		for (const url of [/\/room$/, /\/you$/, /:\d+\/$/]) {
			await page.goBack();
			await expect(page).toHaveURL(url);
		}
		for (const url of [/\/you$/, /\/room$/]) {
			await page.goForward();
			await expect(page).toHaveURL(url);
		}

		const length = await page.evaluate(() => history.length);
		await page.locator('[data-region="room-head"]').getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(/\/you$/);
		expect(await page.evaluate(() => history.length)).toBe(length);
	});

	// AT-10: Tab order of C-01 §6 from the title; each stop draws the 3 px focus ring; Enter on Turns focuses its title.
	test('C-01-AT-10: Tab from the title visits the host card, the checks, then the areas; Enter on Turns', async ({
		world
	}) => {
		const page = await world.openPhone('Hal');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/room');
		await expect(page.locator(CARD)).toBeVisible();
		await title(page).focus();
		await page.keyboard.press('Shift+Tab');
		await expect(page.locator('[data-region="room-head"]').getByRole('button', { name: en.nav.back })).toBeFocused();
		await title(page).focus();

		const turns = row(page, en.room.turns.title);
		const seen: string[] = [];
		for (let i = 0; i < 60 && !(await turns.evaluate((el) => el === document.activeElement)); i++) {
			await page.keyboard.press('Tab');
			const stop = await page.evaluate(() => {
				const el = document.activeElement as HTMLElement;
				const where = el.closest('[data-region]')?.getAttribute('data-region') ?? '';
				return { where, ring: getComputedStyle(el).outlineWidth };
			});
			expect(stop.ring, `the ring on a stop in ${stop.where}`).toBe('3px');
			if (seen.at(-1) !== stop.where) seen.push(stop.where);
		}
		await expect(turns).toBeFocused();
		const at = (r: string) => seen.findIndex((s) => s === r || s.startsWith(r));
		expect(at('host-card'), seen.join(' ')).toBe(0);
		expect(at('room-hub-areas'), seen.join(' ')).toBeGreaterThan(at('host-card'));
		// §6 stops 5-7: a check row's buttons and links, or the "N ready" fold; one of them is always there.
		const checks = seen.findIndex((s) => s === 'checks' || s === 'ready-fold');
		expect(checks, seen.join(' ')).toBeGreaterThan(at('host-card'));
		expect(checks, seen.join(' ')).toBeLessThan(at('room-hub-areas'));

		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/room\/turns$/);
		await expect(title(page)).toBeFocused();
	});

	// AT-12 on the first visit (H-03, before the party): the OS setting, then G-35's switch, each alone.
	// Every CSS animation and transition is recorded as it starts, from the first paint, so a short entrance that has
	// finished by the time the page is idle still counts (with neither setting, it records the page's entrances).
	for (const source of ['os', 'G-35'] as const)
		test(`C-01-AT-12: with reduce motion from ${source}, /room before the party runs no finite animation over 1 ms`, async ({
			world
		}) => {
			const page = await world.openPhone('Ida');
			await page.setViewportSize({ width: 390, height: 844 });
			if (source === 'os') await page.emulateMedia({ reducedMotion: 'reduce' });
			else await prefs(page, { reduceMotion: true });
			await page.addInitScript(() => {
				const seen: string[] = [];
				(window as unknown as { __moved: string[] }).__moved = seen;
				const note = (e: Event) => {
					for (const a of (e.target as Element).getAnimations?.() ?? []) {
						const t = a.effect?.getComputedTiming();
						if (!t || t.iterations === Infinity) continue;
						const ms = Number(t.duration) + Number(t.delay);
						if (ms > 1) seen.push(`${e.type} ${(e.target as Element).tagName} ${ms}ms`);
					}
				};
				for (const type of ['animationstart', 'transitionrun']) document.addEventListener(type, note, true);
			});
			await page.goto('/room');
			await expect(page.locator(CARD)).toBeVisible();
			if (source === 'G-35') await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
			await page.waitForLoadState('networkidle');
			const moved = await page.evaluate(() => (window as unknown as { __moved: string[] }).__moved);
			expect(moved).toEqual([]);
		});

	test('C-01: Take host opens C-22 over the hub, and Not now comes back to it', async ({ world }) => {
		const page = await world.openPhone('Cy');
		// Someone else is here, so Take host asks first (#5279).
		await world.openPhone('Jo');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/you');
		await page.goto('/room');
		await page.locator(CARD).getByRole('button', { name: en.host.take.yes }).click();
		const sheet = page.getByRole('dialog', { name: en.host.take.title });
		await expect(sheet).toBeVisible();
		await page.goBack();
		await expect(sheet).toBeHidden();
		await expect(page).toHaveURL(/\/room$/);
		await expect(page.locator(CARD)).toBeVisible();
	});

	test('C-01-AT-09 split: the nav’s Ready for tonight row is current, the title is its own; the hub’s list hides', async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		// Someone else is here, so Take host asks first (#5279).
		await world.openPhone('Jo');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/room');
		const nav = page.getByRole('navigation', { name: en.room.shell.areasNav });
		const ready = nav.getByRole('link', { name: new RegExp(`^${en.room.checks.heading}`) });
		await expect(ready).toHaveAttribute('aria-current', 'page');
		await expect(ready).toContainText(/Ready$|to fix$/);
		await expect(title(page)).toHaveAccessibleName(en.room.checks.heading);
		// The hub's own area rows hide; Tonight's moments stay, the nav has no row for them (#2156).
		await expect(row(page, en.room.turns.title)).toBeHidden();
		await expect(row(page, en.crate.feature.title)).toBeVisible();
		await expect(page.locator(CARD)).toBeVisible();

		// The nav's Host row, after Tonight: with nobody the host it is Take host, opens C-22 over the page, and the
		// page stays.
		const hostRow = page.getByRole('navigation', { name: en.room.shell.areasNav }).getByRole('link', {
			name: new RegExp(`^${en.host.take.yes}`)
		});
		await expect(hostRow).not.toHaveAttribute('aria-current', 'page');
		await hostRow.click();
		await expect(page.getByRole('dialog', { name: en.host.take.title })).toBeVisible();
		await expect(page).toHaveURL(/\/room$/);
	});

	test('C-01-AT-09: the side panel open stacks the page; at 130 % it splits from 1440, not at 1280', async ({
		world
	}) => {
		const page = await world.openPhone('Jo');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/room');
		const nav = page.getByRole('navigation', { name: en.room.shell.areasNav });
		await expect(nav).toBeVisible();
		await page.getByRole('button', { name: 'Line and controls' }).click();
		await expect(page.locator('aside[data-region="side-panel"]')).toBeVisible();
		await expect(nav).toBeHidden();
		await expect(title(page)).toHaveAccessibleName(en.room.hub.title);
		await expect(row(page, en.room.turns.title)).toBeVisible();

		const big = await world.openPhone('Kit');
		await prefs(big, { textSize: 130 });
		await big.setViewportSize({ width: 1280, height: 800 });
		await big.goto('/room');
		await expect(big.locator('html')).toHaveAttribute('data-text', '130');
		const bigNav = big.getByRole('navigation', { name: en.room.shell.areasNav });
		await expect(title(big)).toHaveAccessibleName(en.room.hub.title);
		await expect(bigNav).toBeHidden();
		await big.setViewportSize({ width: 1440, height: 900 });
		await expect(bigNav).toBeVisible();
		await expect(title(big)).toHaveAccessibleName(en.room.checks.heading);
	});

	// The PR's frames: ROOM_SHOTS=<dir> writes them; any other run skips this.
	test('frames: no host, Alex with locks, you the host', async ({ world }) => {
		const dir = process.env.ROOM_SHOTS;
		test.skip(!dir, 'ROOM_SHOTS not set');
		const ana = await world.openPhone('Ana');
		const alex = await world.openPhone('Alex');
		const shoot = async (page: Page, name: string, sizes: [number, number][]) => {
			for (const [width, height] of sizes) {
				await page.setViewportSize({ width, height });
				await page.goto('/room');
				await expect(page.locator(CARD)).toBeVisible();
				await page.evaluate(() => scrollTo(0, 0));
				await page.waitForTimeout(300);
				await page.screenshot({ path: `${dir}/${name}-${width}.png` });
				if (width >= 1000) continue;
				await page
					.locator(HUB)
					.getByRole('button', { name: new RegExp(`^${en.host.control.night.label}`) })
					.scrollIntoViewIfNeeded();
				await page.waitForTimeout(300);
				await page.screenshot({ path: `${dir}/${name}-${width}-end.png` });
			}
		};
		await shoot(ana, 'none', [
			[390, 844],
			[320, 640]
		]);
		await lock(alex, ['skip', 'settings']);
		await shoot(ana, 'other', [
			[390, 844],
			[1280, 800]
		]);
		await shoot(alex, 'me', [[390, 844]]);
	});

	test("The box: The box's admin opens the admin door over the hub, and over a Room settings page from the split list", async ({
		world
	}) => {
		const ana = await world.openPhone('Ana');
		const door = ana.locator('[data-region="admin-door"]');
		await ana.setViewportSize({ width: 390, height: 844 });
		await ana.goto('/room');
		await row(ana, en.you.help.adminLabel).click();
		await expect(door.getByRole('link', { name: en.you.help.openAdmin })).toBeVisible();
		await expect(ana).toHaveURL(/\/room$/);
		await ana.goBack();
		await expect(door).toHaveCount(0);

		await ana.setViewportSize({ width: 1280, height: 800 });
		await ana.goto('/room/turns');
		await ana.locator('[data-region="areas-box"]').getByRole('link', { name: en.you.help.adminLabel }).click();
		await expect(door.getByRole('link', { name: en.you.help.openAdmin })).toBeVisible();
		await expect(ana).toHaveURL(/\/room\/turns$/);
	});

	// A fresh room's sound check is Not ready (a tag, not the value), so these read the fixture door's every-check-ready
	// moment (D-32).
	test.describe('fixture door', () => {
		test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });
		/** Each shown area value: its text, whether its box cuts it, and whether it sits under its label. */
		const values = (page: Page) =>
			page.locator(`${HUB} .fit`).evaluateAll((els) =>
				els
					.filter((e) => e.getBoundingClientRect().width > 0)
					.map((e) => {
						const r = e.getBoundingClientRect();
						const tx = e.closest('.setr')!.querySelector('.tx')!.getBoundingClientRect();
						const row = e.closest('.setr')!.getBoundingClientRect();
						return {
							text: e.textContent!.trim(),
							cut: e.scrollWidth > e.clientWidth + 0.5 || r.right > row.right + 0.5,
							under: r.top >= tx.bottom - 0.5
						};
					})
			);

		// #4293: at 390 and 430 an area row's value sits whole beside its label ("Sound and output · TV speakers").
		test('C-01: at 390 and 430 every area value shows whole beside its label', async ({ world }) => {
			const ana = await world.openPhone('Ana');
			for (const width of [390, 430]) {
				await ana.setViewportSize({ width, height: 900 });
				await ana.goto('/room?at=theo&host=me');
				await expect(row(ana, en.room.areas.sound)).toContainText(en.room.areas.soundValue.tv);
				await ana.evaluate(() => document.fonts.ready);
				const v = await values(ana);
				expect(
					v.filter((x) => x.cut || x.under).map((x) => x.text),
					`values cut or dropped at ${width}`
				).toEqual([]);
			}
		});

		// C-SET-04 (#4450): at 320, at 100 % and 130 %, every area value shows whole ("…" only past 20 characters); one
		// that doesn't fit beside its label drops under it, never clipped to nothing (#4081's ellipsis was).
		test('C-01: at 320 every area value shows whole, beside or under its label', async ({ world }) => {
			const ana = await world.openPhone('Ana');
			await ana.setViewportSize({ width: 320, height: 900 });
			await ana.goto('/room?at=theo&host=me');
			await expect(row(ana, en.room.areas.sound)).toBeVisible();
			await ana.evaluate(() => document.fonts.ready);
			for (const big of [false, true]) {
				await setBigText(ana, big);
				const v = await values(ana);
				expect(v.map((x) => x.text)).toContain(en.room.areas.soundValue.tv);
				expect(
					v.filter((x) => x.cut || [...x.text].length > 21).map((x) => x.text),
					`cut at 320 (big ${big})`
				).toEqual([]);
			}
		});
	});

	// As G-36-AT-07: the split list's admin row is a document load of /admin (its own bundle, AR-03), never a client
	// route, whenever its href is followed rather than the door (its click handler gone, as a copy without it).
	test("The box: the split list's admin row loads /admin as a document (data-sveltekit-reload)", async ({ world }) => {
		const ana = await world.openPhone('Ana');
		await ana.setViewportSize({ width: 1280, height: 800 });
		await ana.goto('/room/turns');
		const link = ana.locator('[data-region="areas-box"]').getByRole('link', { name: en.you.help.adminLabel });
		await expect(link).toHaveAttribute('href', '/admin');
		await expect(link).toHaveAttribute('data-sveltekit-reload', '');
		// A clone keeps the attributes and drops the door's click handler, so SvelteKit's router decides the load.
		await link.evaluate((a) => a.replaceWith(a.cloneNode(true)));
		const doc = ana.waitForRequest((r) => new URL(r.url()).pathname === '/admin' && r.resourceType() === 'document');
		await link.click();
		await doc;
	});
});
