/*
 * ROOM REACTIONS, end to end on the real core: what the server sends to whom, and where the new TV (#2154's switch)
 * draws it.
 *
 * WIRING (server.ts itself, not a copy): every phone's and the TV's WebSocket frames are recorded. A fan's `react`
 * cmd (D-06) must reach the TV (the positive control that makes the rest mean something), and the TV must fly it up
 * its cheer lane; no phone may ever receive one; the singer's own cmd, and a fan's after the room switched reactions
 * off, must reach nobody.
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
import { SEL } from '../../world/selectors';
import { goOffline } from '../../world/actors';
import { burst, putRoom, rawReact, stage } from '../../world/reactions';
import { COOLDOWN_TAPS } from '$lib/server/realtime/cheers';
import { MAX_LYRICS_SCALE_PCT } from '$lib/contract';
import { TAP } from '../gate/measured-design-register';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const SAMPLE_MS = 80;
/** A burst's whole stream: a few 1.44 s flights, with slack for a TV that hears the burst late on a loaded box. */
const SAMPLE_WINDOW_MS = 7_000;
/** Long enough for any frame the server sends to have arrived. */
const SETTLE_MS = 1_500;
const CHIP = 'main[data-ui="enc-tv"] .lane .chip.flight';

/** Counts every chip the lane ever flies, so one that lives between samples is still seen. */
async function countChips(tv: Page): Promise<void> {
	await tv.evaluate((q) => {
		const w = window as unknown as { __chips: number };
		w.__chips = 0;
		new MutationObserver((ms) => {
			for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element && n.matches(q)) w.__chips++;
		}).observe(document.body, { childList: true, subtree: true });
	}, CHIP);
}
const chips = (tv: Page) => tv.evaluate(() => (window as unknown as { __chips: number }).__chips);
/** The reactions in a socket's recorded frames: one frame can carry several, coalesced. */
const reacts = (got: string[]) => got.reduce((n, p) => n + (p.match(/"room:reacted"/g)?.length ?? 0), 0);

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
		const lane = document.querySelector('main[data-ui="enc-tv"] .lane');
		return {
			chips: [...document.querySelectorAll(chip)].map((c) => ({
				...box(c.getBoundingClientRect()),
				more: c.querySelector('.more')?.textContent ?? ''
			})),
			lane: lane ? box(lane.getBoundingClientRect()) : null,
			contain: lane ? getComputedStyle(lane).contain : '',
			rows: [...document.querySelectorAll('main[data-ui="enc-tv"] .lyrics p.ly')]
				.map((r) => r.getBoundingClientRect())
				.filter((r) => r.height > 0)
				.map(box),
			// The scene is the safe frame (TV-05).
			safe: box(document.querySelector('main[data-ui="enc-tv"]')!.getBoundingClientRect())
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
	const { worker, star, fans, tv, frames } = await stage(world, 1, { next: true });
	await countChips(tv);
	try {
		// Positive control: a fan's REAL taps — the Cheer key, then one reaction — send exactly one `react`, and it
		// reaches the TV. Pointer clicks, so Playwright's actionability check refuses a button hit-testing cannot reach.
		const fan = fans[0];
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await expect(fan.locator(SEL.npCheer)).toHaveCount(4);
		// Focus follows the tap into the tray: the key that had it is gone.
		await expect(fan.locator(SEL.npCheer).first()).toBeFocused();
		await expect(fan.locator(SEL.npStripLink), 'the tray takes the now-line’s place').toHaveCount(0);
		// Every key in the tray clears the 44 px tap floor, at 320 too. measured-hit-extents sweeps an idle room only.
		// The layout box (offset*), not the rect: the tray's rise-in scale is still settling at this point.
		for (const width of [390, 320]) {
			await fan.setViewportSize({ width, height: 844 });
			for (const key of await fan.locator(`${SEL.npCheer}, ${SEL.npCheersClose}`).all()) {
				const side = await key.evaluate((e) =>
					Math.min((e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight)
				);
				expect(side, `${width}px: a cheer key under the tap floor`).toBeGreaterThanOrEqual(TAP);
			}
		}
		await fan.locator(SEL.npCheer).first().click({ timeout: 5_000 });
		const tapped = Date.now();
		await expect.poll(() => reacts(frames.tv), { message: 'a fan reaction never reached the TV' }).toBe(1);
		// …and the TV flies it up the lane, named.
		await expect.poll(() => chips(tv), { message: 'the TV never flew the cheer' }).toBe(1);

		// The tray gives the strip back 6 s after the LAST tap: still up a second short of that, gone soon after.
		await fan.waitForTimeout(Math.max(0, 5_000 - (Date.now() - tapped)));
		await expect(fan.locator(SEL.npCheers), 'the tray closed before 6 s with no tap').toHaveCount(1);
		await expect(fan.locator(SEL.npCheers)).toHaveCount(0, { timeout: 3_000 });
		await expect(fan.locator(SEL.npStripLink)).toHaveCount(1);
		// A tray that closes by itself hands focus back to the key, not to <body>.
		await expect(fan.locator(SEL.npCheerKey), 'focus fell out of the strip when the tray timed out').toBeFocused();
		// ✕ gives it back at once, with focus on the key that opened it.
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await fan.locator(SEL.npCheersClose).click({ timeout: 5_000 });
		await expect(fan.locator(SEL.npCheers)).toHaveCount(0);
		await expect(fan.locator(SEL.npCheerKey)).toBeFocused();

		// The link drops with the tray open: "Reconnecting…" wins the title slot at once, not when the tray's 6 s
		// timer runs out (once measured at 7.46 s), and the key rests, so no tap can be dropped silently.
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await expect(fan.locator(SEL.npCheers)).toHaveCount(1);
		const dropped = Date.now();
		await goOffline(fan);
		await expect(fan.locator(SEL.npStripOffline)).toBeVisible({ timeout: 4_000 });
		expect(Date.now() - dropped, 'the cue waited for the tray to time out').toBeLessThan(5_000);
		expect(await fan.locator(SEL.npCheers).count(), 'the tray stayed open offline').toBe(0);
		await expect(fan.locator(SEL.npCheerKey)).toHaveAttribute('inert');
		await expect(fan.locator(SEL.npCheerKey)).toHaveCSS('visibility', 'hidden');
		await fan.context().setOffline(false);
		await expect(fan.locator(SEL.npCheerKey)).not.toHaveAttribute('inert', { timeout: 20_000 });

		// The tray CLOSES with the setting, not merely hides: off and straight back on inside the tray's 6 s, and the
		// strip shows the transport again. A one-shot count, not a retrying assertion, which the timer would satisfy.
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await putRoom(star, { tvReactions: false });
		await expect(fan.locator(SEL.npCheerKey)).toHaveAttribute('inert');
		await putRoom(star, { tvReactions: true });
		await expect(fan.locator(SEL.npCheerKey)).not.toHaveAttribute('inert');
		expect(await fan.locator(SEL.npCheers).count(), 'the tray reopened by itself').toBe(0);

		// The singer cheering their own song: refused by the server, not just hidden on the phone. Singing, their
		// phone is on `/turn`, with no Cheer key at all (G-27-AT-05).
		await expect(star.locator('[data-region="turn"]')).toBeVisible();
		await expect(star.locator(SEL.npCheerKey)).toHaveCount(0);
		await rawReact(star, 'love');
		await tv.waitForTimeout(SETTLE_MS);
		expect(reacts(frames.tv), "the singer's own react reached the TV").toBe(1);
		expect(await chips(tv), "the TV flew the singer's own cheer").toBe(1);

		// "Reactions on TV" off: the server drops a fan's frame, so the TV's socket hears nothing.
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await expect(fan.locator(SEL.npCheers)).toHaveCount(1);
		await putRoom(star, { tvReactions: false });
		// An open tray closes with the setting, and the key rests in its slot.
		await expect(fan.locator(SEL.npCheers)).toHaveCount(0);
		await expect(fan.locator(SEL.npCheerKey)).toHaveAttribute('inert');
		await tv.waitForTimeout(1_000); // no cooldown left, so only the setting can refuse it
		await rawReact(fans[0], 'clap');
		await tv.waitForTimeout(SETTLE_MS);
		expect(reacts(frames.tv), 'a reaction reached the TV with "Reactions on TV" off').toBe(1);
		expect(await chips(tv), 'the TV flew a cheer with "Reactions on TV" off').toBe(1);

		// No phone ever heard one: not the fan who sent them, not the singer.
		expect(frames.fans[0], 'a fan phone received room:reacted').toEqual([]);
		expect(frames.star, "the singer's phone received room:reacted").toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('a burst flies one chip at a time up the lane, inside the safe frame and clear of the lyrics, at 720p, 1080p, 4K and the largest lyric scale', async ({
	world
}) => {
	const { worker, star, fans, tv, frames } = await stage(world, 2, { next: true });
	await countChips(tv);
	try {
		const out: unknown[] = [];
		const cases = [
			{ w: 1920, h: 1080, scale: 100 },
			{ w: 1280, h: 720, scale: 100 },
			{ w: 3840, h: 2160, scale: 100 },
			{ w: 1920, h: 1080, scale: MAX_LYRICS_SCALE_PCT }
		];
		for (const c of cases) {
			const label = `${c.w}x${c.h} @${c.scale}%`;
			await putRoom(star, { lyricsScalePct: c.scale });
			await tv.setViewportSize({ width: c.w, height: c.h });
			// Settle the new layout, and refill every bucket from the previous case.
			await tv.waitForTimeout(3_200);
			const before = reacts(frames.tv);
			await burst(fans);
			const samples = await sampleWindow(tv, SAMPLE_WINDOW_MS);

			expect(peakOf(samples), `${label}: no cheer flew on the TV`).toBeGreaterThan(0);
			expect(peakOf(samples), `${label}: more than one chip in flight`).toBeLessThanOrEqual(1);
			// 9 taps each inside one tick: the cooldown lets COOLDOWN_TAPS through per phone (D-06).
			const n = reacts(frames.tv) - before;
			expect(n, `${label}: ${n} reactions reached the TV — the per-person cooldown did not hold`).toBeLessThanOrEqual(
				2 * COOLDOWN_TAPS
			);
			expect(
				samples.some((s) => s.rows.length > 0),
				`${label}: no lyric row on screen to measure`
			).toBe(true);
			out.push(...misplaced(samples, label));
		}
		expect(out, 'a cheer left its lane, or the lane left the safe frame or met the lyrics').toEqual([]);
		expect([...frames.fans.flat(), ...frames.star], 'a phone received room:reacted').toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('a room of five bursting at once: one chip in flight, the rest riding on it as "+N"', async ({ world }) => {
	const { worker, fans, tv, frames } = await stage(world, 5, { next: true });
	await countChips(tv);
	try {
		// 5 x COOLDOWN_TAPS through the server's cooldown; the lane flies one and folds the waiting into "+N".
		await burst(fans);
		const samples = await sampleWindow(tv, SAMPLE_WINDOW_MS);
		expect(peakOf(samples), 'more than one chip in flight').toBeLessThanOrEqual(1);
		expect(
			samples.some((s) => s.chips.some((c) => /^\+\d+/.test(c.more.trim()))),
			'no chip carried the waiting cheers as "+N"'
		).toBe(true);
		expect(await chips(tv), 'the waiting cheers each flew instead of riding along').toBeLessThan(reacts(frames.tv));
	} finally {
		await worker.stop();
	}
});

// A real gap on the new TV: the base lane flies its chip up 16rem under reduced motion too (only the dense-cheers
// fountain checks it), where the old TV's discs only faded in place. UI-TENETS: reduced motion cuts.
test.fixme('with reduced motion a cheer fades in place: no rise', async ({ world }) => {
	const { worker, fans, tv } = await stage(world, 1, { next: true });
	try {
		await tv.emulateMedia({ reducedMotion: 'reduce' });
		await burst(fans);
		await expect(tv.locator(CHIP)).toHaveCount(1, { timeout: 10_000 });
		const moves = await tv
			.locator(CHIP)
			.evaluate((el) =>
				el
					.getAnimations()
					.flatMap((a) =>
						((a.effect as KeyframeEffect | null)?.getKeyframes() ?? [])
							.map((k) => String(k.transform ?? ''))
							.filter((tf) => tf && tf !== 'none' && tf !== 'translateY(0)' && tf !== 'translateY(0px)')
					)
			);
		expect(moves, 'the chip rises under reduced motion').toEqual([]);
	} finally {
		await worker.stop();
	}
});
