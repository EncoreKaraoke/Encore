/*
 * ROOM REACTIONS, end to end on the real core: what the server sends to whom, and where the new TV (#2154's switch)
 * draws it.
 *
 * WIRING (server.ts itself, not a copy): the TV's WebSocket frames are recorded, read as the new TV reads them: the
 * bursts in its `cheers`. A fan's `react` cmd (D-06) must reach the TV (the positive control that makes the rest
 * mean something), and the TV must fly it up its cheer lane; the singer's own cmd, and a fan's after the room
 * switched reactions off, must reach nobody. (Phones hear the same `cheers` delta; the old TV-only frame they were
 * kept from went with the old TV.)
 *
 * GEOMETRY: T-04's cheer lane is its own column right of the lyrics (stage/CheerLayer.svelte), so a cheer never
 * crosses a lyric row at all. While phones burst, every sample reads what the layout engine resolved: each chip in
 * flight inside the lane, the lane inside the safe frame and clear of every lyric row, and one chip in flight at a
 * time, the rest riding on the next as "+N" — at 720p, 1080p and 4K, and at the largest lyric scale.
 *
 * Dropped with the old TV's discs: the painted check that a row's pixels win over a disc crossing it (no chip crosses
 * a row now, which the geometry checks), the copy TV's discs under its chip and join card (a copy shows T-14's words,
 * which have no lane), the five-phone waiting line that drops the oldest (the lane's 8-slot buffer folds them into
 * "+N" instead, checked below), and the late-first-frame bound (one flight at a time is structural, not a spacing).
 */
import { test, expect } from '../../world/fixtures';
import { TAPS_PER_PHONE, burst, putRoom, rawReact, stage } from '../../world/reactions';
import { TAP } from '../gate/measured-design-register';
import type { Page } from '@playwright/test';

const SAMPLE_MS = 80;
/** A burst's whole stream: a few 1.44 s flights, with slack for a TV that hears the burst late on a loaded box. */
const SAMPLE_WINDOW_MS = 7_000;
/** Long enough for any frame the server sends to have arrived. */
const SETTLE_MS = 1_500;
const CHIP = 'main.scene .lane .chip.flight';

/** Counts every chip the lane ever flies, and keeps the "+N" each one carried, so one that lives between samples
 *  is still seen. */
async function countChips(tv: Page): Promise<void> {
	await tv.evaluate((q) => {
		const w = window as unknown as { __chips: number; __more: string[] };
		w.__chips = 0;
		w.__more = [];
		new MutationObserver((ms) => {
			for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element && n.matches(q)) w.__chips++;
			for (const c of document.querySelectorAll(q)) {
				const more = c.querySelector('.more')?.textContent?.trim();
				if (more && !w.__more.includes(more)) w.__more.push(more);
			}
		}).observe(document.body, { childList: true, subtree: true, characterData: true });
	}, CHIP);
}
const chips = (tv: Page) => tv.evaluate(() => (window as unknown as { __chips: number }).__chips);
const mores = (tv: Page) => tv.evaluate(() => (window as unknown as { __more: string[] }).__more);

interface Box {
	l: number;
	t: number;
	r: number;
	b: number;
}
interface Sample {
	chips: (Box & { more: string })[];
	lane: Box | null;
	/** The lane's `contain`, whose paint containment clips a chip at the end of its rise. */
	contain: string;
	rows: Box[];
	safe: Box;
}

/** Every chip and every box it must stay inside or clear of, in one round trip so they describe one frame. */
async function sample(tv: Page): Promise<Sample> {
	return tv.evaluate((chip) => {
		const box = (r: DOMRect) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
		const lane = document.querySelector('main.scene .lane');
		return {
			chips: [...document.querySelectorAll(chip)].map((c) => ({
				...box(c.getBoundingClientRect()),
				more: c.querySelector('.more')?.textContent ?? ''
			})),
			lane: lane ? box(lane.getBoundingClientRect()) : null,
			contain: lane ? getComputedStyle(lane).contain : '',
			rows: [...document.querySelectorAll('main.scene .lyrics p.ly')]
				.map((r) => r.getBoundingClientRect())
				.filter((r) => r.height > 0)
				.map(box),
			// The scene is the safe frame (TV-05).
			safe: box(document.querySelector('main.scene')!.getBoundingClientRect())
		};
	}, CHIP);
}

async function sampleWindow(tv: Page, ms: number): Promise<Sample[]> {
	const samples: Sample[] = [];
	const until = Date.now() + ms;
	while (Date.now() < until) {
		samples.push(await sample(tv));
		await tv.waitForTimeout(SAMPLE_MS);
	}
	return samples;
}

const inside = (a: Box, b: Box) => a.l >= b.l - 0.5 && a.r <= b.r + 0.5 && a.t >= b.t - 0.5 && a.b <= b.b + 0.5;
const across = (a: Box, b: Box) => a.l >= b.l - 0.5 && a.r <= b.r + 0.5;
const overlaps = (a: Box, b: Box) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

/** Every chip outside the lane's width, a lane outside the safe frame or unclipped, and every lyric row the lane
 *  overlaps. Not the chip's top: its rise ends a little above the lane as it fades out, clipped there by the lane's
 *  paint containment, which is checked instead. */
function misplaced(samples: Sample[], label: string) {
	const out: unknown[] = [];
	for (const [i, s] of samples.entries()) {
		if (!s.lane) {
			out.push({ label, sample: i, what: 'no lane on T-04' });
			continue;
		}
		if (!inside(s.lane, s.safe)) out.push({ label, sample: i, what: 'lane outside the safe frame', lane: s.lane });
		if (!/strict|paint/.test(s.contain)) out.push({ label, sample: i, what: 'lane does not clip', contain: s.contain });
		for (const c of s.chips)
			if (!across(c, s.lane)) out.push({ label, sample: i, what: 'chip wider than the lane', c });
		for (const r of s.rows) if (overlaps(s.lane, r)) out.push({ label, sample: i, what: 'lane over a lyric row', r });
	}
	return out;
}
const peakOf = (samples: Sample[]) => Math.max(...samples.map((s) => s.chips.length));

test('the server sends a reaction to the TV only, and refuses the singer and a room that turned them off', async ({
	world
}) => {
	const { worker, star, fans, tv, told } = await stage(world, 1);
	await countChips(tv);
	try {
		// Positive control: a fan's REAL tap on Clap in Now's cheers row (G-27, ENC-NGNOW-006) sends exactly one `react`,
		// and it reaches the TV. A pointer click, so Playwright's actionability check refuses a button hit-testing cannot
		// reach. The card's own behaviour is cheer.spec's G-27 tests. On the canvas: the phone's drawer went
		// (ENC-NGBE-090), and this fan is up after the song, so their phone's Now leads with their turn, no cheers row.
		const fan = fans[0];
		await fan.setViewportSize({ width: 1024, height: 768 });
		// A cold /now grows Now in place (ENC-NGW-003), the song with its cheers row.
		await fan.goto('/now');
		const rx = fan.locator('[data-region="cheers-row"]');
		const clap = rx.getByRole('button', { name: /^Clap for / });
		await expect(clap).toBeVisible({ timeout: 10_000 });
		// Every reaction key on the card clears the 44 px tap floor, at the canvas's narrowest too (37.5em).
		// measured-hit-extents sweeps an idle room only. The layout box (offset*), not the rect, so a press-in scale
		// cannot shrink it.
		for (const width of [1024, 600]) {
			await fan.setViewportSize({ width, height: 768 });
			for (const key of await rx.getByRole('button').all()) {
				const side = await key.evaluate((e) =>
					Math.min((e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight)
				);
				expect(side, `${width}px: a reaction key under the tap floor`).toBeGreaterThanOrEqual(TAP);
			}
		}
		await clap.click({ timeout: 5_000 });
		await expect.poll(() => told.size, { message: 'a fan reaction never reached the TV' }).toBe(1);
		// …and the TV flies it up the lane, named.
		await expect.poll(() => chips(tv), { message: 'the TV never flew the cheer' }).toBe(1);

		// The singer cheering their own song: refused by the server, not just hidden on the phone. Singing, their
		// phone is on `/turn`, with no reaction keys at all (G-27-AT-05).
		await expect(star.locator('[data-region="turn"]')).toBeVisible();
		await expect(star.locator('[data-region="reactions"], [data-region="cheers-row"]')).toHaveCount(0);
		await rawReact(star, 'love');
		await tv.waitForTimeout(SETTLE_MS);
		expect(told.size, "the singer's own react reached the TV").toBe(1);
		expect(await chips(tv), "the TV flew the singer's own cheer").toBe(1);

		// "Reactions on TV" off: the server drops a fan's frame, so the TV's socket hears nothing.
		await putRoom(star, { tvOnScreen: { cheers: false } });
		await tv.waitForTimeout(1_000); // past the last tick, so only the setting can keep it off the TV
		await rawReact(fans[0], 'clap');
		await tv.waitForTimeout(SETTLE_MS);
		expect(told.size, 'a reaction reached the TV with "Reactions on TV" off').toBe(1);
		expect(await chips(tv), 'the TV flew a cheer with "Reactions on TV" off').toBe(1);
	} finally {
		await worker.stop();
	}
});

test('a burst flies one chip at a time up the lane, inside the safe frame and clear of the lyrics, at 720p, 1080p, 4K and the largest lyric scale', async ({
	world
}) => {
	const { worker, star, fans, tv } = await stage(world, 2);
	await countChips(tv);
	try {
		const out: unknown[] = [];
		// C-04's lyric sizes; `huge` is the largest.
		const cases = [
			{ w: 1920, h: 1080, size: 'bigger' },
			{ w: 1280, h: 720, size: 'bigger' },
			{ w: 3840, h: 2160, size: 'bigger' },
			{ w: 1920, h: 1080, size: 'huge' }
		];
		for (const c of cases) {
			const label = `${c.w}x${c.h} @${c.size}`;
			await putRoom(star, { tvLyrics: { size: c.size } });
			await tv.setViewportSize({ width: c.w, height: c.h });
			// Settle the new layout, and refill every bucket from the previous case.
			await tv.waitForTimeout(3_200);
			const n = await burst(fans);
			const samples = await sampleWindow(tv, SAMPLE_WINDOW_MS);

			expect(peakOf(samples), `${label}: no cheer flew on the TV`).toBeGreaterThan(0);
			expect(peakOf(samples), `${label}: more than one chip in flight`).toBeLessThanOrEqual(1);
			// NEW-08: cheers are unlimited, so the server takes every tap; the lane still flies one chip at a time.
			expect(n, `${label}: the server refused some reactions`).toBe(2 * TAPS_PER_PHONE);
			expect(
				samples.some((s) => s.rows.length > 0),
				`${label}: no lyric row on screen to measure`
			).toBe(true);
			out.push(...misplaced(samples, label));
		}
		expect(out, 'a cheer left its lane, or the lane left the safe frame or met the lyrics').toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('a room of five bursting at once: one chip in flight, the rest riding on it as "+N"', async ({ world }) => {
	const { worker, fans, tv, told } = await stage(world, 5);
	await countChips(tv);
	try {
		// 5 x TAPS_PER_PHONE, every one taken (NEW-08); the lane flies one and folds the waiting into "+N".
		await burst(fans);
		const samples = await sampleWindow(tv, SAMPLE_WINDOW_MS);
		expect(peakOf(samples), 'more than one chip in flight').toBeLessThanOrEqual(1);
		// From the observer, not the samples: the burst flies as one "+7" chip, and a take of the flourish slot (Get
		// ready's brighten, the scene's flicker) ends it at once (TVS-28b), on a loaded TV before any sample (#4052).
		expect(
			(await mores(tv)).some((m) => /^\+\d+/.test(m)),
			'no chip carried the waiting cheers as "+N"'
		).toBe(true);
		// Against the bursts the TV was told, which is what its lane could fly.
		expect(await chips(tv), 'the waiting cheers each flew instead of riding along').toBeLessThan(told.size);
	} finally {
		await worker.stop();
	}
});

// TVS-28b (#4318): a chip that gives way to a flourish mid-flight never lands, so the cheers that came during its flight
// fly once the slot is free, with no further cheer to start them. The chip is held mid-flight (its animation paused) so
// the second burst surely waits behind it, and the take is the fixture build's handle on the one slot (`encFlourish`).
test('cheers waiting behind a chip that gives way to a flourish fly once the slot is free', async ({ world }) => {
	const { worker, fans, tv, told } = await stage(world, 5);
	await countChips(tv);
	try {
		await burst(fans.slice(0, 1));
		await tv.waitForFunction((q) => {
			const a = document.querySelector(q)?.getAnimations() ?? [];
			for (const x of a) x.pause();
			return a.length > 0;
		}, CHIP);
		const flown = await chips(tv);
		const before = told.size;
		await burst(fans.slice(1));
		await expect.poll(() => told.size, { message: 'the TV was told the second burst' }).toBeGreaterThan(before);
		// Every frame the server sends has arrived, so no later delta starts the waiting cheers on its own.
		await tv.waitForTimeout(SETTLE_MS);
		await tv.evaluate(() => (window as unknown as { encFlourish: { take(ms: number): void } }).encFlourish.take(1_200));
		await expect(tv.locator(CHIP), 'the held chip gave way').toHaveCount(0);
		await expect
			.poll(() => chips(tv), { message: 'the waiting cheers never flew', timeout: 6_000 })
			.toBeGreaterThan(flown);
	} finally {
		await worker.stop();
	}
});

// T-04 §8 (#5006): under reduced motion a chip appears and goes as a static update. UI-TENETS: reduced motion cuts.
test('with reduced motion a cheer appears with no motion: no rise, no fade', async ({ world }) => {
	const { worker, fans, tv } = await stage(world, 1);
	try {
		await tv.emulateMedia({ reducedMotion: 'reduce' });
		await burst(fans);
		await expect(tv.locator(CHIP)).toHaveCount(1, { timeout: 10_000 });
		const moves = await tv.locator(CHIP).evaluate((el) => el.getAnimations().length);
		expect(moves, 'the chip animates under reduced motion').toBe(0);
	} finally {
		await worker.stop();
	}
});
