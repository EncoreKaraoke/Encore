// ENC-NGSR-001 on an ENCORE_FIXTURES=1 build: the phone's Search tab (search.md §7, NG-040). The hero holds the field
// and the crates under it, then Recent, Searched tonight and Keywords (AT-SR-01); a keyword narrows to its songs with
// a removable chip (AT-SR-02); a crate narrows the search to its songs and shows as a chip (AT-SR-03). The search
// answers, the crates and the library's tags are routed, so each state is the one the test names.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { signColourOf } from '$lib/contract/sign-colour';
import type { Song } from '$lib/contract';
import { en } from '$lib/copy/en';

const s = en.search;
const HERO = '[data-region="search-hero"]';
const field = (page: Page) => page.locator(HERO).getByRole('searchbox');
const rows = (page: Page) => page.locator('[data-region="search-scoped"] [data-song-id]');
const song = (id: string, title: string, artist: string): Song => ({
	id,
	title,
	artist,
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: false,
	signColour: signColourOf(id)
});
const ok = (route: Route, data: unknown) => route.fulfill({ json: { ok: true, data } });
const DUETS = [
	song('d1', 'Islands in the Stream', 'Dolly Parton, Kenny Rogers'),
	song('d2', 'Shallow', 'Lady Gaga, Bradley Cooper'),
	song('d3', 'Dancing Queen', 'ABBA')
];
const crate = (id: string, name: string, n: number) => ({
	id,
	name,
	phase: null,
	hidden: false,
	order: 0,
	count: n,
	readyCount: n,
	readyNow: n,
	featured: false
});

/** A ready media row as `/api/library` serves it. */
const media = (id: string, title: string, artist: string) => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title,
	artist,
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: `${id}/inst.m4a`,
	lyricsStatus: 'ready'
});
/** Two songs tagged 80s, one rock. */
const LIBRARY = {
	library: [
		media('m1', 'Take On Me', 'a-ha'),
		media('m2', "Livin' on a Prayer", 'Bon Jovi'),
		media('m3', 'Zombie', 'The Cranberries')
	],
	processing: [],
	noMakerFailed: [],
	tags: { m1: ['80s'], m2: ['80s'], m3: ['rock'] },
	facets: {
		artists: [],
		tags: [
			{ tag: 'rock', count: 1 },
			{ tag: '80s', count: 2 }
		]
	},
	filter: null
};

/** Sam's phone on Search at `width`, with two crates and the library above. */
async function open(page: Page, width = 390, path = '/search') {
	await page.route('**/api/songs/search?*', (route) => {
		const q = new URL(route.request().url()).searchParams.get('q') ?? '';
		if (!q) return ok(route, { part: 'suggest', recent: ['abba', 'queen'], tonight: ['duets'] });
		return ok(route, { part: 'library', q, ready: [], cant: [], total: 0 });
	});
	await page.route('**/api/room/crates', (route) =>
		ok(route, [crate('c-duets', 'Duets', 3), crate('c-80s', '80s night', 5)])
	);
	await page.route('**/api/room/crates/c-duets', (route) =>
		ok(route, { ...crate('c-duets', 'Duets', 3), items: [], songs: DUETS })
	);
	await page.route('**/api/library', (route) => route.fulfill({ json: LIBRARY }));
	await page.setViewportSize({ width, height: 844 });
	await page.goto(`${path}${path.includes('?') ? '&' : '?'}at=arrive&state=joined`);
	// The canvas (37.5em up) has the band's field and no hero or Keywords.
	if (width >= 600) return;
	await expect(field(page)).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-region="search-keywords"]')).toBeVisible();
}

for (const width of [390, 360])
	test(`AT-SR-01 at ${width}: the hero holds the field and the crates; Recent, Searched tonight, Keywords follow`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await open(page, width);
		const hero = page.locator(HERO);
		await expect(hero.getByRole('heading', { level: 1 })).toHaveText(en.nav.search);
		await expect(hero.getByRole('list', { name: s.inCrate }).getByRole('button')).toHaveText(['Duets', '80s night']);
		await expect(page.locator('[data-region="search"] .bd h2')).toHaveText([s.recent, s.tonight, s.keywords]);
		// Sung before first, then the tags, most songs first.
		const keywords = page.locator('[data-region="search-keywords"] .chip');
		await expect(keywords).toHaveText([s.sungBefore, '80s', 'rock']);
		// The hero comes first, under it the chips; no Surprise me on Search (NG-040 §1).
		const heroBox = await hero.boundingBox();
		const recent = await page.getByRole('heading', { name: s.recent }).boundingBox();
		expect(recent!.y).toBeGreaterThanOrEqual(heroBox!.y + heroBox!.height - 1);
		await expect(page.getByRole('button', { name: en.surprise.label })).toHaveCount(0);
		await field(page).blur();
		await expect(page).toHaveScreenshot(`search-tab-${width}.png`, { animations: 'disabled' });
	});

test('AT-SR-02: the keyword 80s lists its songs, and its "80s ✕" chip removes the filter', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page);
	await page.locator('[data-region="search-keywords"]').getByRole('button', { name: '80s', exact: true }).click();
	await expect(page).toHaveURL(/[?&]tag=80s/);
	await expect(page.locator('[data-region="search-scoped"] h2')).toHaveText(s.scope.songs(2));
	await expect(rows(page)).toHaveCount(2);
	const chip = page.locator(HERO).getByRole('button', { name: s.scope.remove('80s') });
	await expect(chip).toHaveText('80s');
	// The crates make way for the filter.
	await expect(page.locator('[data-region="search-crates"]')).toHaveCount(0);
	await field(page).blur();
	await expect(page).toHaveScreenshot('search-tag-390.png', { animations: 'disabled' });
	await chip.click();
	await expect(page).not.toHaveURL(/tag=/);
	await expect(page.locator('[data-region="search-keywords"]')).toBeVisible();
	await expect(field(page)).toBeFocused();
});

test('AT-SR-03: a crate scopes the field to its songs and shows its name as a chip', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page);
	await page.locator(HERO).getByRole('button', { name: 'Duets', exact: true }).click();
	await expect(page).toHaveURL(/[?&]crate=c-duets/);
	await expect(page.locator(HERO).getByRole('button', { name: s.scope.remove(s.scope.crate('Duets')) })).toHaveText(
		s.scope.crate('Duets')
	);
	const head = page.locator('[data-region="search-scoped"] h2');
	await expect(head).toHaveText(s.scope.crateHead('Duets', 3));
	await expect(rows(page)).toHaveCount(3);
	// The field searches inside the crate.
	await field(page).pressSequentially('abba', { delay: 50 });
	await expect(head).toHaveText(s.scope.foundIn(1, 'Duets'));
	await expect(rows(page)).toHaveCount(1);
	await expect(page).toHaveURL(/q=abba/);
	await field(page).blur();
	await expect(page).toHaveScreenshot('search-crate-390.png', { animations: 'disabled' });
	// A reload keeps the scope and the query.
	await page.reload();
	await expect(head).toHaveText(s.scope.foundIn(1, 'Duets'), { timeout: 15_000 });
});

// The canvas has no hero or Keywords, but a scope in a link still narrows the list, so its chip shows and clears it.
for (const [scope, label, n] of [
	['crate=c-duets', s.scope.crate('Duets'), 3],
	['tag=80s', '80s', 2]
] as const)
	test(`on the canvas at 1180, /search?${scope} opened cold shows its chip, and ✕ clears it`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await open(page, 1180, `/search?${scope}`);
		const band = page.locator('[data-region="top-band"]').getByRole('searchbox');
		await expect(band).toBeVisible({ timeout: 15_000 });
		await expect(rows(page)).toHaveCount(n);
		const chip = page.locator('[data-region="search-scope"]').getByRole('button', { name: s.scope.remove(label) });
		await expect(chip).toHaveText(label);
		await chip.click();
		await expect(page).not.toHaveURL(/crate=|tag=/);
		await expect(page.locator('[data-region="search-scope"]')).toHaveCount(0);
		await expect(page.locator('[data-region="search-suggest"] .chip').first()).toBeVisible();
		await expect(band).toBeFocused();
	});

test('AT-SR-02: Sung before lists the songs you sang last time', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.route('**/api/room/shelves/you-sang-last-time', (route) =>
		ok(route, { shelf: 'you-sang-last-time', title: '', songs: DUETS.slice(0, 2), total: 2, readyCount: 2 })
	);
	await open(page);
	await page.locator('[data-region="search-keywords"]').getByRole('button', { name: s.sungBefore }).click();
	await expect(page).toHaveURL(/[?&]sung=1/);
	await expect(page.locator('[data-region="search-scoped"] h2')).toHaveText(s.scope.songs(2));
	await expect(rows(page)).toHaveCount(2);
	await expect(page.locator(HERO).getByRole('button', { name: s.scope.remove(s.sungBefore) })).toBeVisible();
});
