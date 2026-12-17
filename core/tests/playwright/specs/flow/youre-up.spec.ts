// G-24 slice 1 (You're up) on an ENCORE_FIXTURES=1 build: `?at=theo&state=youre-up` puts Sam's song on stage in its
// intro, and the guest phone (Sam) on `/turn` shows You're up. Start in view at 320 × 130 %, focus and Tab, the count's
// one Start, the duet title, the partner-not-ready form, Move us later waiting for the server, reduced motion, and the
// ignition once per turn.
import type { Page } from '@playwright/test';
import { test, expect, firstSnapshot, type FlowRoom } from '../../world/flow-room';
import { toastSaying } from '../../world/toast';

const UP = '[data-screen="G-24"]';

/** Sam's phone on `/turn` holding the `theo` moment, before any state is loaded. */
async function samOnTurn(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	return guest.page;
}

/** Loads `state`, waits for the turn screen, then runs `check`. */
async function whileShowing(room: FlowRoom, page: Page, state: string, check: () => Promise<void>): Promise<void> {
	await room.load('theo', state);
	await expect(page.locator('[data-region="turn"]')).toBeVisible();
	await check();
}

test('G-24-AT-01, AT-10: at 320 × 130 % Start is in view; focus starts on the sign; Tab reaches Start', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const screen = page.locator(UP);
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(screen.getByRole('heading', { level: 1, name: "You're up, Sam!" })).toBeFocused();
		// The key and the guide are the room's defaults, so no "what's set" line (#5195).
		await expect(screen.locator('[data-region="turn-setnow"]')).toHaveCount(0);
		const start = screen.getByRole('button', { name: 'Start' });
		await expect(start).toBeInViewport({ ratio: 1 });
		await page.keyboard.press('Tab');
		await expect(start).toBeFocused();
	});
});

test("#5232: a guide set on deck, the key left at 0, shows You're up's line", async ({ room }) => {
	const page = await samOnTurn(room);
	await whileShowing(room, page, 'youre-up-guide', async () => {
		await expect(page.locator(`${UP} [data-region="turn-setnow"]`)).toHaveText('Key 0 (original) · guide full');
	});
});

test("#5826: a song with no guide mix says the guide is off, and a guide set on deck doesn't show", async ({
	room
}) => {
	const page = await samOnTurn(room);
	const line = page.locator(`${UP} [data-region="turn-setnow"]`);
	// The room's default is Low, but this song has no guide to play.
	await whileShowing(room, page, 'youre-up,key-two,deck-no-guide', async () => {
		await expect(line).toHaveText('Key +2 (higher) · guide off');
	});
	// A guide picked on deck has no guide to play either, so with the key at 0 there is no line.
	await whileShowing(room, page, 'youre-up-guide,deck-no-guide', async () => {
		await expect(page.locator(UP)).toBeVisible();
		await expect(line).toHaveCount(0);
	});
});

/** Every `cmd` op the page sends, read as it leaves its socket, from its next load; returns how many were Starts. */
async function hookResumes(page: Page): Promise<() => Promise<number>> {
	await page.addInitScript(() => {
		const w = window as unknown as { __ops: string[] };
		w.__ops = [];
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.startsWith('{')) {
				const f = JSON.parse(data) as { t?: string; op?: { op?: string } };
				if (f.t === 'cmd' && f.op?.op) w.__ops.push(f.op.op);
			}
			return send.call(this, data);
		};
	});
	return () =>
		page.evaluate(() => (window as unknown as { __ops: string[] }).__ops.filter((o) => o === 'play.resume').length);
}

test('G-24-AT-09: the count shows 5, goes down, and sends one play.resume at 0', async ({ room }) => {
	const page = await samOnTurn(room);
	const resumes = await hookResumes(page);
	await page.clock.install();
	const screen = page.locator(UP);
	// A fresh page, so the send hook and the clock are in from its start.
	const snapshot = firstSnapshot(page);
	await page.reload();
	await snapshot;
	await room.load('theo', 'youre-up');
	await expect(screen.locator('.reason')).toHaveText('Starts by itself in 5');
	// R5-32: the live region says the sentence once, and holds it while the number ticks.
	const said = screen.locator('p.vh[aria-live="polite"]');
	await expect(said).toHaveText('Starts by itself in 5 seconds');
	await page.clock.runFor(1_000);
	await expect(screen.locator('.reason b')).toHaveText('4');
	await expect(said).toHaveText('Starts by itself in 5 seconds');
	await page.clock.runFor(4_000);
	await expect.poll(resumes).toBe(1);
	await page.clock.runFor(3_000);
	expect(await resumes()).toBe(1);
});

test('G-24-AT-17 (DL-OWN-22): over a lead-in, no Start; "Sing in 7" counts down, no play.resume, Singing at 6 s', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const resumes = await hookResumes(page);
	const snapshot = firstSnapshot(page);
	await page.reload();
	await snapshot;
	const screen = page.locator(UP);
	// The page's own marks: when the count first shows 6 (2.0 s of song) and when Singing shows (6.0 s).
	await page.evaluate(() => {
		const w = window as unknown as { __marks: Record<string, number> };
		w.__marks = {};
		new MutationObserver(() => {
			const n = document.querySelector('[data-region="turn-leadin"] b')?.textContent;
			if (n === '6') w.__marks.six ??= performance.now();
			if (document.querySelector('[data-turn-screen="singing"]')) w.__marks.singing ??= performance.now();
		}).observe(document.body, { subtree: true, childList: true, characterData: true });
	});
	await whileShowing(room, page, 'youre-up-leadin', async () => {
		const lead = screen.locator('[data-region="turn-leadin"]');
		await expect(lead).toHaveText('Sing in 7');
		await expect(screen.getByRole('button', { name: 'Start' })).toHaveCount(0);
		await expect(screen.getByText(/Starts by itself/)).toHaveCount(0);
		await expect(lead.locator('b')).toHaveText('6', { timeout: 2_500 });
		await expect(page.locator('[data-turn-screen="singing"]')).toBeVisible({ timeout: 7_000 });
		const m = await page.evaluate(() => (window as unknown as { __marks: Record<string, number> }).__marks);
		// 4 s of song apart; the page reads the song clock every 100 ms, so each mark may be up to 100 ms late.
		expect(Math.abs(m.singing! - m.six! - 4_000)).toBeLessThanOrEqual(200);
		expect(await resumes()).toBe(0);
	});
	// With no lead-in (the first line under 3 s), the default You're up.
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(screen.locator('.reason')).toContainText('Starts by itself in');
		await expect(screen.getByRole('button', { name: 'Start' })).toBeVisible();
	});
});

test('G-24 §7.2, AR-25: back online the count shows 3 at once for a whole second, and Start goes 3 s on', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const resumes = await hookResumes(page);
	await page.clock.install();
	const snapshot = firstSnapshot(page);
	await page.reload();
	await snapshot;
	await room.load('theo', 'youre-up');
	const screen = page.locator(UP);
	await expect(screen.locator('.reason')).toHaveText('Starts by itself in 5');
	// Paused from here, so only the steps below move the page's time, never the test's own waits.
	await page.clock.pauseAt(await page.evaluate(() => Date.now() + 300));
	await page.context().setOffline(true);
	// §7.2, AT-13: the count goes only once S-01 shows offline, after its 3 s.
	await page.clock.runFor(3_100);
	await expect(screen.locator('.reason')).toHaveCount(0);
	// Every count the page shows from here, in order ('-' while none is).
	await page.evaluate(() => {
		const w = window as unknown as { __counts: string[] };
		const read = () => document.querySelector('[data-screen="G-24"] .reason b')?.textContent ?? '-';
		w.__counts = [read()];
		new MutationObserver(() => {
			const n = read();
			if (w.__counts.at(-1) !== n) w.__counts.push(n);
		}).observe(document.body, { subtree: true, childList: true, characterData: true });
	});
	await page.context().setOffline(false);
	// The dial's backoff runs on the page's clock: step it until the count is back.
	await expect(async () => {
		await page.clock.runFor(50);
		await expect(screen.locator('.reason')).toBeVisible({ timeout: 100 });
	}).toPass({ timeout: 20_000 });
	const counts = await page.evaluate(() => (window as unknown as { __counts: string[] }).__counts);
	expect(counts, `counts shown: ${counts.join(' ')}`).toEqual(['-', '3']);
	// The reset fell in the last 50 ms stepped. Its second starts over, so the 3 lasts it whole…
	await page.clock.runFor(900);
	await expect(screen.locator('.reason b')).toHaveText('3');
	// …and Start goes no sooner than 3 s after the reset (at most 2.95 s by here), then once.
	await page.clock.runFor(2_000);
	expect(await resumes(), 'no Start before 3 s from reconnect').toBe(0);
	await page.clock.runFor(200);
	await expect.poll(resumes).toBe(1);
});

test('G-24-AT-14: a duet names both singers', async ({ room }) => {
	const page = await samOnTurn(room);
	await whileShowing(room, page, 'youre-up-duet', async () => {
		await expect(page.locator(UP).getByRole('heading', { level: 1 })).toHaveText("You're up, Sam and Priya!");
	});
});

test('G-24-AT-08: partner not ready asks Sing it solo or Move us later, with no count and no bloom', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const screen = page.locator('[data-turn-screen="partner"]');
	await whileShowing(room, page, 'partner-missing', async () => {
		await expect(screen.getByText("Priya isn't ready.")).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Sing it solo' })).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Move us later' })).toBeVisible();
		await expect(screen.getByText(/Starts by itself/)).toHaveCount(0);
		await expect(screen.locator('[data-region="turn-bloom"]')).toHaveCount(0);
	});
});

test("#5338: on the partner's phone, the lead away, the plate offers only Move us later", async ({ room }) => {
	const page = await samOnTurn(room);
	const screen = page.locator('[data-turn-screen="partner"]');
	await whileShowing(room, page, 'partner-missing-mate', async () => {
		await expect(screen.getByRole('button', { name: 'Move us later' })).toBeVisible();
		await expect(screen.getByRole('button', { name: 'Sing it solo' })).toHaveCount(0);
	});
});

test("#5337: singing as the duet's partner, no End song, and the sound sheet has the guide, not the key", async ({
	room
}) => {
	const page = await samOnTurn(room);
	await whileShowing(room, page, 'singing-duet-mate', async () => {
		const turn = page.locator('[data-region="turn"]');
		await expect(turn.getByRole('button', { name: 'End song' })).toHaveCount(0);
		await turn.getByRole('button', { name: 'Guide voice' }).click();
		const sheet = page.getByRole('dialog');
		await expect(sheet.getByRole('heading', { name: 'Guide voice' })).toBeVisible();
		await expect(sheet.getByRole('heading', { name: 'Key', exact: true })).toHaveCount(0);
		// The partner's guide isn't remembered for them, so the sheet promises nothing (#5374).
		await expect(sheet.getByText(/next time you sing/)).toHaveCount(0);
		// R5-36: the (i) beside the title is the feature's one explanation.
		await sheet.getByRole('button', { name: 'About', exact: true }).click();
		await expect(sheet.getByRole('note')).toHaveText('The singer, quietly underneath you.');
	});
});

test("#5337: the partner's Restart is the room's: under a Playback lock it is off, and a tap says why", async ({
	room
}) => {
	const page = await samOnTurn(room);
	await whileShowing(room, page, 'singing-duet-mate-locked', async () => {
		const turn = page.locator('[data-region="turn"]');
		const restart = turn.getByRole('button', { name: 'Restart' });
		await expect(restart).toHaveAttribute('aria-disabled', 'true');
		await restart.click({ force: true });
		await expect(toastSaying(page, 'Only Alex can change this right now.')).toBeVisible();
		await expect(turn.getByText(/again from the top\?$/)).toHaveCount(0);
	});
});

test('G-24 §6: Move us later is not optimistic: refused (the real room has no such turn), the plate stays and Sam stays on /turn', async ({
	room
}) => {
	const page = await samOnTurn(room);
	const moved = page.getByText('Moved your duet back one turn');
	await whileShowing(room, page, 'partner-missing', async () => {
		await page.locator('[data-turn-screen="partner"]').getByRole('button', { name: 'Move us later' }).click();
		await page.waitForTimeout(1_000);
		expect(new URL(page.url()).pathname).toBe('/turn');
		await expect(moved).toHaveCount(0);
	});
});

test('G-24-AT-11: with reduced motion nothing on You’re up is running', async ({ room }) => {
	const page = await samOnTurn(room);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(page.locator(UP)).toBeVisible();
		await expect(page.locator(`${UP} .ignite`)).toHaveCount(0);
		const running = await page.evaluate(() => {
			const finite = (a: Animation) => a.effect?.getTiming().iterations !== Infinity;
			return document.getAnimations().filter((a) => a.playState === 'running' && finite(a)).length;
		});
		expect(running).toBe(0);
	});
});

test('G-24 §9: the ignition runs under the youre-up exception, once per turn: not again when the screen comes back', async ({
	room
}) => {
	const page = await samOnTurn(room);
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(page.locator(`${UP} [data-motion-exception="youre-up"]`)).toHaveCount(1);
		// The first showing marks the turn as ignited on this phone (the load may have shown it more than once already).
		expect(await page.evaluate(() => sessionStorage.getItem('enc-ignited:turn-sam-valerie'))).toBe('1');
	});
	// Away (the real room's stand-in) and back to the same turn: no second ignition.
	await room.load('theo');
	await whileShowing(room, page, 'youre-up', async () => {
		await expect(page.locator(`${UP} .ignite`)).toHaveCount(0);
	});
});
