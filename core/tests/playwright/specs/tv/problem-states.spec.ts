// ENC-TVC-091 (#2153, screens/tv/PROBLEM-STATES §4): every row of the problem-state matrix through the fixture loader
// (`?state=`, `maker=off`, `storage=low`, `screen=removed|too-many`, `drift=600`), Playwright offline and a suspended
// AudioContext. Each row shows its screen and its exact `en-tv.ts` strings, nothing focusable but T-07's button, no
// alarm colour on a box problem, never "worker" or "machine", "Encore" only as T-09's peak word, and clears as §1
// says. Then §3's screen order: T-16 > T-15 > T-07 > copy roles > the server's scene. A TV extra turning itself off
// has no TV copy (§1's last row): problem-states-extra-off.spec.ts shows each state draws the same through it. Each row
// held 10 s throttled is tv-perf/problem-states.perf.ts; the per-screen budgets are each screen's spec.
import type { Browser, Route } from '@playwright/test';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { test, expect } from '../../world/fixtures';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';
import { mockBlocked, openTvRoom, type TvRoom } from '../../world/tv-room';
import { t } from '$lib/copy/en-tv-screens';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const tv = t.tv;
const TAG = 'main.scene[data-screen="T-04"] .tag';
const PAUSED = 'main.scene[data-screen="T-04"] [data-tv-header][data-state="paused"]';
const OFFLINE = 'main.scene[data-screen="T-04"] [data-tv-header][data-state="offline"]';
/** Between's header in a state (#6052: T-06's band and T-16 fold into it, tv.md §1). */
const BETWEEN = (state: string) => `main.scene[data-screen="T-02"] [data-tv-header][data-state="${state}"]`;
// The address phones type (mDNS) is a hostname, not the app's name.
const ADDRESS = /encore\.local/gi;

const focusables = () =>
	[
		...document.querySelectorAll<HTMLElement>(
			'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
		)
	].map((el) => el.textContent?.trim() ?? el.tagName);

/** Every element of the problem's own block drawn in a `status.error` colour (text, fill, edge), and the colours looked
 *  for. Only the block: singer slot 7 is the same tomato, and a chip in it is a person, not an alarm. */
const alarmColours = (sel: string) => {
	const root = document.querySelector(sel)!;
	const probe = document.createElement('i');
	root.append(probe);
	const colours = ['--enc-color-status-error-fg', '--enc-color-status-error-text', '--enc-color-status-error-plate']
		.filter((v) => getComputedStyle(probe).getPropertyValue(v).trim())
		.map((v) => {
			probe.style.color = `var(${v})`;
			return getComputedStyle(probe).color;
		});
	probe.remove();
	const hits: string[] = [];
	for (const el of [root, ...root.querySelectorAll('*')]) {
		const cs = getComputedStyle(el);
		for (const p of ['color', 'backgroundColor', 'borderTopColor', 'borderLeftColor', 'outlineColor', 'fill', 'stroke'])
			if (colours.includes(cs[p as 'color'])) hits.push(`<${el.tagName.toLowerCase()} class="${el.className}"> ${p}`);
	}
	return { colours, hits };
};

/** §4's checks on whatever row is up: its screen, its strings, the focus rule, the words rule, the colour rule. */
async function shows(
	room: TvRoom,
	screen: string,
	strings: string[],
	o: { box?: string; peak?: boolean; timeout?: number } = {}
) {
	await expect(room.root).toHaveAttribute('data-screen', screen, { timeout: o.timeout ?? 5_000 });
	const text = room.page.locator('[data-tv-root]');
	for (const s of strings) await expect(text).toContainText(s, { timeout: o.timeout ?? 5_000 });
	// R4C-18: hands-off, so no TV state has a button but T-07's.
	expect(await room.page.evaluate(focusables)).toEqual(screen === 'T-07' ? [tv.t07.button] : []);
	const words = ((await text.textContent()) ?? '').replace(ADDRESS, '');
	// AR-38: the server is "the box" to the room; "worker" is Admin's word only.
	expect(words).not.toMatch(/worker|machine/i);
	// R8 (GAPS G-31): the app's name only as T-09's peak word.
	expect(o.peak ? words.replace(tv.phase.peak.word, '') : words).not.toMatch(/encore/i);
	if (o.box) {
		const { colours, hits } = await room.page.evaluate(alarmColours, o.box);
		expect(colours.length, 'the status.error colours resolve on the TV').toBeGreaterThan(0);
		expect(hits, 'no alarm colour on a box problem').toEqual([]);
	}
}

const open = (browser: Browser, baseURL: string, at: Moment, state?: string, overrides?: Record<string, string>) =>
	openTvRoom(browser, baseURL, { at, state, overrides });

test.describe('PROBLEM-STATES §1, each row', () => {
	test('Box starting: T-01 waiting, then attract', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'doors', 'T-01/waiting');
		try {
			await shows(room, 'T-01', [tv.t01.waiting.hero, tv.qr.waiting, tv.t01.waiting.live], {
				box: '.attract'
			});
			await expect(room.root).toHaveAttribute('data-scene', 'waiting');
			await room.load('doors');
			await expect(room.root).toHaveAttribute('data-scene', 'attract');
		} finally {
			await room.close();
		}
	});

	test('Code expired: T-01 strikes the old code for 4 s, then the new one', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'doors');
		try {
			await room.load('doors', 'T-01/expired');
			await shows(room, 'T-01', [tv.t01.expired.hero, tv.qr.expired, tv.t01.expired.live]);
			await expect(room.page.locator('.attract')).not.toHaveAttribute('data-state', 'expired', { timeout: 7_000 });
			await expect(room.page.locator('[data-tv-root]')).not.toContainText(tv.t01.expired.hero);
		} finally {
			await room.close();
		}
	});

	test('Room full: T-01 full, the server cap, until a spot opens', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'doors', 'T-01/full');
		try {
			await shows(room, 'T-01', [tv.t01.full.hero, tv.t01.full.live(20)]);
			await room.load('doors');
			await expect(room.page.locator('[data-tv-root]')).not.toContainText(tv.t01.full.hero);
		} finally {
			await room.close();
		}
	});

	test('No worker: T-02 box line and On hold, no alarm colour; it clears when the maker is back', async ({
		browser,
		world
	}) => {
		const room = await open(browser, world.baseURL, 'packed', 'T-02', { maker: 'off' });
		try {
			// The held turn here is the hero's: its On hold sits on the hero's song line (DL-BLD-173).
			await shows(room, 'T-02', [tv.box.maker, tv.line.onHold], { box: '[data-box-line]' });
			await expect(room.page.locator('[data-song-line] [data-held]')).toHaveText(tv.line.onHold);
			await expect(room.page.locator('[data-box-line="maker"]')).toHaveText(tv.box.maker);
			await room.load('packed', 'T-02');
			await expect(room.page.locator('[data-box-line]')).toHaveCount(0);
		} finally {
			await room.close();
		}
	});

	test('Box nearly full: T-02 box line, no alarm colour; it clears when storage frees', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'jo', 'T-02', { storage: 'low' });
		try {
			await shows(room, 'T-02', [tv.box.storage], { box: '[data-box-line]' });
			await expect(room.page.locator('[data-box-line="storage"]')).toHaveText(tv.box.storage);
			await room.load('jo', 'T-02');
			await expect(room.page.locator('[data-box-line]')).toHaveCount(0);
		} finally {
			await room.close();
		}
	});

	test("A song couldn't be made: T-05 error, its singer keeps their spot", async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'theo', 'T-05/error');
		try {
			// The singer's chip names whose song it is, so the words don't (#4830).
			await shows(room, 'T-05', [tv.t05.pill.failed, tv.t05.errorHero, tv.t05.errorFooter]);
		} finally {
			await room.close();
		}
	});

	// #6052: Between's header says Couldn't play and whose song for its 5 s, in place of T-06's band.
	test("A song couldn't play: Between's header says so for its 5 s, then it ends", async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'jo', 'T-06/failed');
		try {
			await shows(room, 'T-02', [tv.header.couldntPlay]);
			await expect(room.page.locator(`${BETWEEN('couldnt-play')} [data-slot="left"]`)).toContainText(
				/'s song|The song/
			);
			await expect(room.page.locator(BETWEEN('couldnt-play'))).toHaveCount(0, { timeout: 8_000 });
		} finally {
			await room.close();
		}
	});

	// #6054: on the next-gen T-04 Paused is the header's state, with who paused as its chip.
	test('Paused: T-04 holds the header state naming who paused; resume clears it', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'theo', 'paused');
		try {
			await shows(room, 'T-04', [tv.header.paused]);
			await expect(room.page.locator(PAUSED)).toContainText(tv.header.paused);
			await expect(room.page.locator(`${PAUSED} .chip`)).toBeVisible();
			await room.load('theo', 'T-04');
			await expect(room.page.locator(PAUSED)).toHaveCount(0);
		} finally {
			await room.close();
		}
	});

	test("Skipped: Between's header names who skipped, for its 5 s", async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'jo', 'T-06/skipped');
		try {
			await shows(room, 'T-02', [tv.header.skipped]);
			await expect(room.page.locator(`${BETWEEN('skipped')} .chip`)).toBeVisible();
			await expect(room.page.locator(BETWEEN('skipped'))).toHaveCount(0, { timeout: 8_000 });
		} finally {
			await room.close();
		}
	});

	test('Slow network: a stalled stream mid-song shows Catching up in the beat dots, until it moves', async ({
		browser,
		world
	}) => {
		test.setTimeout(60_000);
		// t04-audio.spec's stall: the song's first 12 s come in and it plays, then its next range hangs; the watchdog's
		// reload is served whole.
		const wav = tone({ seconds: 240, hz: [440], rate: 22050, amp: 0.4 });
		const end = 44 + 12 * 22050 * 2;
		let stalled = false;
		const stall = async (route: Route) => {
			const from = Number(/bytes=(\d+)/.exec(route.request().headers()['range'] ?? '')?.[1] ?? 0);
			if (stalled) return serveAudio(route, wav);
			if (from >= end) {
				stalled = true;
				await new Promise((r) => setTimeout(r, 30_000));
				return route.abort().catch(() => {});
			}
			return route.fulfill({
				status: 206,
				contentType: 'audio/wav',
				headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${end - 1}/${wav.length}` },
				body: wav.subarray(from, end)
			});
		};
		const room = await open(browser, world.baseURL, 'theo');
		try {
			// The page's own route wins over the context's tone.
			await room.page.route('**/media/fixture/stage.wav', stall);
			await room.page.reload();
			await resumeStageAudio(room.page);
			await expect(room.page.locator(TAG)).toHaveText(tv.t04.catchingUp, { timeout: 20_000 });
			await shows(room, 'T-04', [tv.t04.catchingUp]);
			await expect(room.page.locator(TAG)).toHaveCount(0, { timeout: 10_000 });
		} finally {
			await room.close();
		}
	});

	test('Copy out of sync: T-14 600 ms behind shows the sync chip', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'theo', undefined, { role: 'words', drift: '600' });
		try {
			await shows(room, 'T-14', [tv.t14.catchingUp]);
			await expect(room.page.locator('[data-sync]')).toHaveText(tv.t14.catchingUp);
		} finally {
			await room.close();
		}
	});

	// #6054: the header's Reconnecting state, with its retry, in place of the old band's tag.
	test('Reconnecting, mid-song: the stage stays with the header saying so, until the socket is back', async ({
		browser,
		world
	}) => {
		const room = await open(browser, world.baseURL, 'theo', 'T-04');
		try {
			await room.ctx.setOffline(true);
			await expect(room.page.locator(OFFLINE)).toContainText(tv.header.reconnecting, { timeout: 6_000 });
			await shows(room, 'T-04', [tv.header.reconnecting]);
			await room.ctx.setOffline(false);
			await expect(room.page.locator(OFFLINE)).toHaveCount(0, { timeout: 10_000 });
		} finally {
			await room.close();
		}
	});

	// #6052: offline Between keeps its screen; the header says Reconnecting and the stage dims (T-16 folds in, tv.md §1).
	test("Can't reach the box: Between's header says Reconnecting, no alarm colour; back online it clears", async ({
		browser,
		world
	}) => {
		const room = await open(browser, world.baseURL, 'jo', 'T-02');
		try {
			await room.ctx.setOffline(true);
			await expect(room.page.locator(BETWEEN('offline'))).toContainText(tv.header.reconnecting, { timeout: 6_000 });
			await shows(room, 'T-02', [tv.header.reconnecting], { box: '[data-tv-header]' });
			await expect(room.page.locator('[data-tv-header][data-dim]')).toHaveCount(1);
			await room.ctx.setOffline(false);
			await expect(room.page.locator(BETWEEN('offline'))).toHaveCount(0, { timeout: 10_000 });
		} finally {
			await room.close();
		}
	});

	test('Screen taken out: T-15 names who did it; let back in, it leaves', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'crowd8', undefined, { screen: 'removed' });
		try {
			await shows(room, 'T-15', [tv.t15.removed.hero, tv.t15.removed.body('Sam')]);
			await room.load('crowd8');
			await expect(room.root).not.toHaveAttribute('data-screen', 'T-15');
		} finally {
			await room.close();
		}
	});

	test("Too many screens: T-15 says the party's limit", async ({ browser, world }) => {
		// A too-many screen closes its own socket once told (D-28), so it is a removed one first, then told.
		const room = await open(browser, world.baseURL, 'crowd8', undefined, { screen: 'removed' });
		try {
			await room.load('crowd8', undefined, { screen: 'too-many' });
			await shows(room, 'T-15', [tv.t15.tooMany.hero, tv.t15.tooMany.body(3)]);
		} finally {
			await room.close();
		}
	});

	test('Sound blocked: T-07, its one button; OK with the sound running leaves it', async ({ browser, world }) => {
		const room = await openTvRoom(browser, world.baseURL, { at: 'doors', init: mockBlocked });
		try {
			await shows(room, 'T-07', [tv.t07.hero, tv.t07.body, tv.t07.button]);
			await room.page.evaluate(() => ((window as unknown as { __blocked: boolean }).__blocked = false));
			await room.page.keyboard.press('Enter');
			await expect(room.root).not.toHaveAttribute('data-screen', 'T-07');
		} finally {
			await room.close();
		}
	});

	test('No lyrics: T-04 says so; the next song has its words', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'theo', 'T-04/nolyrics');
		try {
			await shows(room, 'T-04', [tv.t04.singOut, tv.t04.noLyrics]);
			await room.load('theo', 'T-04');
			await expect(room.page.locator('[data-tv-root]')).not.toContainText(tv.t04.noLyrics);
		} finally {
			await room.close();
		}
	});

	test('"Encore" only as the T-09 peak word', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'jo', 'T-09/peak');
		try {
			await shows(room, 'T-09', [tv.phase.peak.word, tv.t09.peak.sub], { peak: true });
		} finally {
			await room.close();
		}
	});
});

test.describe('PROBLEM-STATES §3, one screen at a time: T-16 > T-15 > T-07 > copy roles > the scene', () => {
	test('T-16 over T-15: a removed screen that loses the box between songs shows T-16', async ({ browser, world }) => {
		const room = await open(browser, world.baseURL, 'jo', 'T-02', { screen: 'removed' });
		try {
			await expect(room.root).toHaveAttribute('data-screen', 'T-15');
			await room.ctx.setOffline(true);
			await expect(room.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
			await room.ctx.setOffline(false);
		} finally {
			await room.close();
		}
	});

	test('T-15 over T-07: a removed screen with its sound blocked shows T-15', async ({ browser, world }) => {
		const room = await openTvRoom(browser, world.baseURL, {
			at: 'crowd8',
			overrides: { screen: 'removed' },
			init: mockBlocked
		});
		try {
			await room.page.waitForTimeout(2_000);
			await expect(room.root).toHaveAttribute('data-screen', 'T-15');
		} finally {
			await room.close();
		}
	});

	test('T-07 over the scene on the main screen; a copy needs no sound, so its role shows', async ({
		browser,
		world
	}) => {
		const main = await openTvRoom(browser, world.baseURL, { at: 'theo', init: mockBlocked });
		try {
			await expect(main.root).toHaveAttribute('data-screen', 'T-07', { timeout: 5_000 });
		} finally {
			await main.close();
		}
		const board = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: { role: 'board' },
			init: mockBlocked
		});
		try {
			await board.page.waitForTimeout(2_000);
			await expect(board.root).toHaveAttribute('data-screen', 'T-13');
		} finally {
			await board.close();
		}
	});

	test('Copy roles over the scene: mid-song a board shows T-13 and a words screen T-14, not the stage', async ({
		browser,
		world
	}) => {
		for (const [role, screen] of [
			['board', 'T-13'],
			['words', 'T-14']
		] as const) {
			const room = await open(browser, world.baseURL, 'theo', undefined, { role });
			try {
				await expect(room.root).toHaveAttribute('data-screen', screen);
			} finally {
				await room.close();
			}
		}
	});
});
