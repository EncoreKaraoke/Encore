// ENC-NGW-004 on an ENCORE_FIXTURES=1 build: the band's turn shapes on Sam's phone at 1180 × 820, where the phone
// would open /turn. `duet`: Sam's Valerie is next after Shallow. At `theo`: `youre-up` and `singing` put Sam's song on
// stage; `failed-has-next`, it failed with Jolene ready behind it; `out-of-line`, Sam stepped out.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const BAND = '[data-region="band"]';

/** Sam's phone on home at the canvas's wide size, before any state is loaded. */
async function samWide(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/', host: '/search', tv: '/tv' });
	await guest.page.emulateMedia({ reducedMotion: 'reduce' });
	await guest.page.setViewportSize({ width: 1180, height: 820 });
	return guest.page;
}
const shape = (page: Page, s: string) =>
	expect(page.locator(BAND)).toHaveAttribute('data-band', s, { timeout: 15_000 });
const LIVE = '[data-region="line-live-song"]';
/** wide.md §4: while your song is on stage, it heads the Line lit as yours, its second line the band's. */
async function lineHeads(page: Page, title: string, said: string): Promise<void> {
	const live = page.locator(LIVE);
	await expect(live).toHaveAttribute('data-mine', '');
	await expect(live.locator('b')).toHaveText(title);
	await expect(live.locator('small')).toHaveText(said);
}

test("AT-W-11: next, the band lights and offers I'm ready / Not yet", async ({ room }) => {
	const page = await samWide(room);
	await room.load('duet');
	await shape(page, 'next');
	const band = page.locator(BAND);
	await expect(band.locator('.big')).toHaveText("You're next");
	await expect(band.locator('.st')).toHaveText(/^Valerie\s·\safter Shallow/);
	const ready = band.getByRole('button', { name: "I'm ready" });
	await expect(ready).toHaveAttribute('aria-pressed', 'false');
	await expect(band.getByRole('button', { name: 'Not yet' })).toBeVisible();
	await page.evaluate(() => {
		const w = window as unknown as { __ops: string[] };
		w.__ops = [];
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.includes('"turn.ready"')) w.__ops.push('turn.ready');
			return send.call(this, data);
		};
	});
	await ready.click();
	await expect
		.poll(() => page.evaluate(() => (window as unknown as { __ops: string[] }).__ops))
		.toContain('turn.ready');
	// Said ready (G-23 §5): the band holds it pressed.
	await room.load('duet', 'deck-ready');
	await expect(ready).toHaveAttribute('aria-pressed', 'true');
	expect(new URL(page.url()).pathname).toBe('/');
});

test('AT-W-11: next with your song still being made, the band reads "Getting <song> ready" with Sing another', async ({
	room
}) => {
	const page = await samWide(room);
	await room.load('duet', 'deck-prep');
	await shape(page, 'prep');
	const band = page.locator(BAND);
	await expect(band.locator('.st')).toHaveText(/^Getting Valerie ready\s·\safter Shallow$/);
	await expect(band.getByRole('button', { name: 'Sing another' })).toBeVisible();
	await expect(band.getByRole('button', { name: "I'm ready" })).toHaveCount(0);
});

test("#6042: next, the band's Key and Guide set your next turn; under 64em Guide's pill opens On deck", async ({
	room
}) => {
	const page = await samWide(room);
	await room.load('duet');
	await shape(page, 'next');
	const sound = page.locator(BAND).locator('[data-region="deck-sound"]');
	await expect(sound.getByRole('group', { name: 'Key' })).toBeVisible();
	await expect(sound.getByText('Guide', { exact: true })).toBeVisible();
	await page.evaluate(() => {
		const w = window as unknown as { __prefs: string[] };
		w.__prefs = [];
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.includes('"turn.prefs"')) w.__prefs.push(data);
			return send.call(this, data);
		};
	});
	await sound.getByRole('button', { name: 'Key up' }).click();
	await expect
		.poll(() => page.evaluate(() => (window as unknown as { __prefs: string[] }).__prefs.join('\n')))
		.toMatch(/"op":"turn\.prefs".*"keyShift":1/);
	await page.setViewportSize({ width: 820, height: 1180 });
	const pill = sound.getByRole('button', { name: /^Guide: .+\. Change$/ });
	await pill.click();
	await expect(page.locator('[data-region="turn-deck"]')).toBeVisible();
});

// #6042 (the #6210 review): a joined duet's partner sets Guide only; the key is the lead's.
test("#6042: next as a duet's partner, the band has Guide and no Key", async ({ room }) => {
	const page = await samWide(room);
	await room.load('duet', 'deck-duet-mate');
	await shape(page, 'next');
	const sound = page.locator(BAND).locator('[data-region="deck-sound"]');
	await expect(sound.getByText('Guide', { exact: true })).toBeVisible();
	await expect(sound.getByRole('group', { name: 'Key' })).toHaveCount(0);
});

test("AT-W-12: you're up, the band grows, counts down and offers Start now; no /turn", async ({ room }) => {
	const page = await samWide(room);
	await room.load('theo', 'youre-up');
	await shape(page, 'up');
	const band = page.locator(BAND);
	await expect(band.locator('.big')).toHaveText("You're up");
	await expect(band.locator('.st')).toHaveText(/^Valerie\s·\sstarts in \d+$/);
	await expect(band.getByRole('button', { name: 'Start now' })).toBeVisible();
	expect((await band.boundingBox())?.height).toBeGreaterThanOrEqual(112);
	expect(new URL(page.url()).pathname).toBe('/');
	await lineHeads(page, 'Valerie', "You're up");
});

test('AT-W-13: singing, Skip asks "End <song>? · It still counts" in the band', async ({ room }) => {
	const page = await samWide(room);
	await room.load('theo', 'singing');
	await shape(page, 'singing');
	const band = page.locator(BAND);
	const title = (await band.locator('[data-song-meta]').textContent()) ?? '';
	await expect(band.locator('.st')).toHaveText(/^You\s·\s\d+:\d\d left$/);
	await lineHeads(page, title, 'You · singing');
	await band.getByRole('button', { name: 'Skip (ends your song)' }).click();
	await shape(page, 'ask');
	await expect(band.locator('.big')).toHaveText(`End ${title}?`);
	await expect(band.locator('.st')).toHaveText('It still counts');
	await band.getByRole('button', { name: 'Keep singing' }).click();
	await shape(page, 'singing');
	expect(new URL(page.url()).pathname).toBe('/');
});

test("AT-W-14: couldn't play offers Try again / Sing <next> / Pick another, spot kept", async ({ room }) => {
	const page = await samWide(room);
	await room.load('theo', 'failed-has-next');
	await shape(page, 'failed');
	const band = page.locator(BAND);
	await expect(band.locator('.big')).toHaveText("Couldn't play");
	await expect(band.locator('.st')).toHaveText(/you keep your spot$/);
	for (const name of ['Try again', 'Sing Jolene', 'Pick another'])
		await expect(band.getByRole('button', { name, exact: true })).toBeVisible();
	await lineHeads(page, 'Valerie', "Couldn't play");
});

test("AT-W-15: the band's song is the Line's live song, and \"You're Nth\" is your row's place", async ({ room }) => {
	const page = await samWide(room);
	await room.load('theo');
	await shape(page, 'rest');
	const band = page.locator(BAND);
	const live = page.locator(LIVE);
	await expect(live).not.toHaveAttribute('data-mine', '');
	await expect(live.locator('b')).toHaveText((await band.locator('[data-song-meta]').textContent()) ?? '');
	const nth = /You're (\d+)(?:st|nd|rd|th)/.exec((await band.locator('.st').textContent()) ?? '')?.[1];
	expect(nth, 'the band at rest says your place').toBeTruthy();
	await expect(page.locator('[data-view="everyone"] [data-mine] .pl').first()).toHaveText(nth!);
});

// The progress line and You're up's countdown move, so they are masked.
test('the turn shapes at 1180 × 820 match their baselines', async ({ room }) => {
	const page = await samWide(room);
	const band = page.locator(BAND);
	const shot = { animations: 'disabled' as const, mask: [band.locator('.bprog')] };
	await room.load('duet');
	await shape(page, 'next');
	await expect(band).toHaveScreenshot('band-next-1180x820.png', shot);
	// Under 64em (r6 spot-ondeck 820): Key and the Guide pill, then I'm ready and Not yet, under the head.
	await page.setViewportSize({ width: 820, height: 1180 });
	await expect(band).toHaveScreenshot('band-next-820x1180.png', shot);
	await page.setViewportSize({ width: 1180, height: 820 });
	await room.load('theo', 'youre-up');
	await shape(page, 'up');
	const up = { ...shot, mask: [...shot.mask, band.locator('.st')] };
	await expect(band).toHaveScreenshot('band-up-1180x820.png', up);
	// The Line's head row repeats the band (r6 spot-up).
	await expect(page.locator(LIVE)).toHaveScreenshot('line-up-1180x820.png', { animations: 'disabled' });
	const narrow = async (name: string, opts: typeof shot) => {
		await page.setViewportSize({ width: 820, height: 1180 });
		await expect(band).toHaveScreenshot(`${name}-820x1180.png`, opts);
		await page.setViewportSize({ width: 1180, height: 820 });
	};
	await narrow('band-up', up);
	await room.load('theo', 'singing');
	await shape(page, 'singing');
	await band.getByRole('button', { name: 'Skip (ends your song)' }).click();
	await shape(page, 'ask');
	await expect(band).toHaveScreenshot('band-ask-1180x820.png', shot);
	await narrow('band-ask', shot);
	await room.load('theo', 'failed-has-next');
	await shape(page, 'failed');
	await expect(band).toHaveScreenshot('band-failed-1180x820.png', shot);
	await narrow('band-failed', shot);
});

test('out of the line, the band at rest offers Get back in; a /turn on the canvas is home', async ({ room }) => {
	const page = await samWide(room);
	// The page's own `?state=`: its first snapshot has Sam's turns stepped out (the room's next one puts them back).
	await page.goto('/?at=theo&state=out-of-line');
	await shape(page, 'out');
	await expect(page.locator(BAND).locator('.st')).toHaveText(/Out of the line\s·\ssongs kept/);
	await expect(page.locator(BAND).getByRole('button', { name: 'Get back in' })).toBeVisible();
	// No /turn on the canvas: it hands over to home's entry, the query with it, and the band says the same.
	await page.goto('/turn?at=theo&state=out-of-line');
	await expect(page).toHaveURL(/\/\?at=theo&state=out-of-line$/);
	await shape(page, 'out');
});

/** Neither of the band song's two lines is cut to "…". */
const whole = (page: Page) =>
	page
		.locator(`${BAND} .bsong`)
		.evaluate((el) => [...el.querySelectorAll('b, .st')].every((t) => t.scrollWidth <= t.clientWidth));

test('#6349: out of the line, the song and its status stay whole, one row at 1180 and two at 820', async ({ room }) => {
	const page = await samWide(room);
	await page.goto('/?at=theo&state=out-of-line');
	await shape(page, 'out');
	const band = page.locator(BAND);
	const shot = { animations: 'disabled' as const, mask: [band.locator('.bprog')] };
	// r6 spot-out: the status alone, no singer before it.
	await expect(band.locator('.st')).toHaveText(/^Out of the line\s·\ssongs kept$/);
	expect(await whole(page)).toBe(true);
	const back = band.getByRole('button', { name: 'Get back in' });
	const top = (sel: string) => band.locator(sel).evaluate((el) => el.getBoundingClientRect().top);
	expect(Math.abs((await top('.bsong')) - (await top('.bact')))).toBeLessThan(16);
	await expect(band).toHaveScreenshot('band-out-1180x820.png', shot);
	// Under 64em, Get back in ends the controls' row: still two rows.
	await page.setViewportSize({ width: 820, height: 1180 });
	await expect(back).toBeVisible();
	expect(Math.abs((await top('.bctl')) - (await top('.bact')))).toBeLessThan(16);
	expect(await whole(page)).toBe(true);
	await expect(band).toHaveScreenshot('band-out-820x1180.png', shot);
});
