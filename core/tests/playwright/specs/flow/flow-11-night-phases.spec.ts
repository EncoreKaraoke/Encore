// ENC-QA-014 (#2155): flow 11 · Night phase transitions, step by step on its diagram (EncoreUI-Assets
// flows/11-night-phases.md), on an ENCORE_FIXTURES=1 build, on a 390 phone and a 1280 laptop. Each phase (the
// fixture's `phase=` override) restyles the phone (`<html data-phase>`, Discover's sign) and, between songs, the TV
// shows its card (T-09). The host picks a phase on Night phases (C-07): the pick goes to the real room as manual.
// "On a real room" is the server's own clock (phases.ts, a 10 s tick), steered by the room's phase times in minutes
// after midnight (0 is always past, 2879 never): the host's prompt (H-08) and Not yet, the switch when nobody answers,
// Turn auto back on, a pick that waits for the song's end, and Reduced motion's colour-only change.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { toast, toastSaying } from '../../world/toast';
import type { Phase } from '$lib/contract/state';
import { en } from '$lib/copy/en';
import { splitDots } from '$lib/copy/sep';
import { t as tvEn } from '$lib/copy/en-tv-screens';

const QUICK = { timeout: 5_000 };
const VIEWPORTS = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } };
const PHASES = ['warmup', 'peak', 'late'] as const;
const CARD = tvEn.tv.t09;

async function sam(
	room: FlowRoom,
	path: string,
	size: { width: number; height: number }
): Promise<{ page: Page; tv: Page }> {
	const { guest, tv } = await room.open('theo', { guest: path, host: '/search', tv: '/tv' });
	await guest.page.setViewportSize(size);
	return { page: guest.page, tv: tv.page };
}

for (const [vp, size] of Object.entries(VIEWPORTS)) {
	test.describe(vp, () => {
		test(`Flow 11 · Warm-up → Peak → Late night: the phone restyles and the TV shows each phase's card (${vp})`, async ({
			room
		}) => {
			const { page, tv } = await sam(room, '/', size);
			for (const phase of PHASES) {
				await room.load('theo', undefined, { phase });
				await expect(page.locator('html')).toHaveAttribute('data-phase', phase, QUICK);
				await expectScreen(page, 'G-05');
				// The canvas's sign plate, or the phone hero's line (ENC-NGRM-001).
				await expect(page.locator('[data-region="discover"] :is(.sign, .ph)[data-phase]')).toHaveText(
					en.discover.sign[phase],
					QUICK
				);
				// The change lands between songs: the TV's card for it, with who is up next.
				await room.load('theo', `T-09/${phase}`);
				await expectScreen(tv, 'T-09');
				const card = tv.locator('[data-screen="T-09"]');
				const words: { word?: string; sub: string } = CARD[phase];
				await expect(card).toContainText(words.sub, QUICK);
				if (words.word) await expect(card).toContainText(words.word, QUICK);
				await expect(card).toContainText(CARD.upNext, QUICK);
			}
		});

		test(`Flow 11 · Night phases: the host picks Late night, which turns the automatic switch off (${vp})`, async ({
			room
		}) => {
			const { page } = await sam(room, '/room/phases', size);
			await room.load('theo', undefined, { phase: 'peak' });
			await expectScreen(page, 'C-07');
			const now = page.locator('[data-region="phase-now"]');
			await expect(now).toContainText('Peak', QUICK);
			const put = page.waitForRequest((r) => r.url().endsWith('/api/room/phase') && r.method() === 'PUT');
			await page
				.locator('[data-region="phase-pick"]')
				.getByRole('button', { name: /^Late night/ })
				.click();
			expect((await put).postDataJSON()).toEqual({ phase: 'late', mode: 'manual' });
			// The real room took it; the fixture's late night is the state it leads to.
			await room.load('theo', undefined, { phase: 'late' });
			await expect(now).toContainText('Late night', QUICK);
			await expect(page.locator('html')).toHaveAttribute('data-phase', 'late', QUICK);
		});
	});
}

const k = en.room.phases;
const NAME: Record<Phase, string> = { warmup: 'Warm-up', peak: 'Peak', late: 'Late night' };
const NEVER = 2879;
/** Up to one 10 s tick, with room for a loaded host. */
const TICK = { timeout: 30_000 };
/** The minute with no answer, then the next tick. */
const SWITCH = { timeout: 100_000 };

const phaseOn = (page: Page) => page.evaluate(() => document.documentElement.dataset.phase);
const tvPhase = (tv: Page) => tv.locator('[data-tv-root]').getAttribute('data-phase');
// The toast's line is a DotLine (DL-BLD-78, #4111): its dots are `::before`s, so its text is the items run together.
const prompt = (page: Page, to: Phase) =>
	page.locator('[data-sonner-toast]').filter({ hasText: splitDots(en.toast.phase.soon(NAME[to])).join('') });

async function put(page: Page, url: string, data: unknown): Promise<void> {
	const res = await page.request.put(url, { data });
	expect(res.status(), await res.text()).toBe(200);
}

/** Alex (host) and Sam on Discover, and the TV, with the room's phase times set to `times`. */
async function night(world: World, times: { phasePeakAt: number; phaseLateAt: number }) {
	const alex = await world.openPhone('Alex');
	const sam = await world.openPhone('Sam');
	expect((await alex.request.post('/api/room/host')).status()).toBe(200);
	const tv = await world.openTv();
	await put(alex, '/api/room/settings', { patch: times });
	// The clock back on: the world turns it off at Start (PIN_PHASE), and these follow the clock.
	await put(alex, '/api/room/phase', { mode: 'auto' });
	for (const page of [alex, sam]) await page.goto('/');
	return { alex, sam, tv };
}

/** Every surface shows `phase`: the phones' theme and the TV's backdrop. */
async function allIn(phase: Phase, phones: Page[], tv: Page, o = TICK): Promise<void> {
	for (const page of phones) await expect.poll(() => phaseOn(page), o).toBe(phase);
	await expect.poll(() => tvPhase(tv), o).toBe(phase);
}

test.describe('Flow 11 · on a real room', () => {
	test('Room warming up → the host is asked "Peak in 1 min" (H-08); Not yet keeps Warm-up, held 20 min', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { alex, sam, tv } = await night(world, { phasePeakAt: 0, phaseLateAt: NEVER });
		await expect(prompt(alex, 'peak')).toBeVisible(TICK);
		await expectScreen(alex, 'H-08');
		// Its lead is bold, as the prototype's.
		await expect(prompt(alex, 'peak').locator('b', { hasText: 'Peak in 1 min' })).toBeVisible();
		await expect(prompt(sam, 'peak'), 'only the host is asked').toHaveCount(0);
		await alex.getByRole('button', { name: en.toast.phase.notYet }).click();
		await expect(toast(alex).getByText(en.toast.phase.held)).toBeVisible();
		await expect(prompt(alex, 'peak')).toHaveCount(0);
		await allIn('warmup', [alex, sam], tv);
	});

	test('No answer in 1 min → Peak on all three surfaces together, the TV’s phase card between songs (T-09)', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, sam, tv } = await night(world, { phasePeakAt: 0, phaseLateAt: NEVER });
		await expect(prompt(alex, 'peak')).toBeVisible(TICK);
		await expect(toast(alex).getByText(en.toast.phase.switched('peak'))).toBeVisible(SWITCH);
		await expect(tv.locator('[data-phase-card]')).toHaveAttribute('data-phase-card', 'peak');
		await allIn('peak', [alex, sam], tv);
		await expect(toast(sam).getByText(en.toast.phase.switched('peak')), 'the Undo is the asked phone’s').toHaveCount(0);
	});

	test('Winding down → "Late night in 1 min"; no answer → Late night on every surface', async ({ world }) => {
		test.setTimeout(300_000);
		// The clock takes the room to Peak on its own (a pick would turn Auto off), then Late night is due.
		const { alex, sam, tv } = await night(world, { phasePeakAt: 0, phaseLateAt: NEVER });
		await allIn('peak', [alex, sam], tv, SWITCH);
		await put(alex, '/api/room/settings', { patch: { phaseLateAt: 1 } });
		await expect(prompt(alex, 'late')).toBeVisible(TICK);
		await expect(toast(alex).getByText(en.toast.phase.switched('late night'))).toBeVisible(SWITCH);
		await allIn('late', [alex, sam], tv);
	});

	test('After a pick, Night phases (C-07) says auto is paused; Turn auto back on clears it, and the clock carries on', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { alex } = await night(world, { phasePeakAt: NEVER - 1, phaseLateAt: NEVER });
		await put(alex, '/api/room/phase', { phase: 'peak' });
		await alex.goto('/room/phases');
		await expectScreen(alex, 'C-07');
		const paused = alex.locator('[data-region="auto-paused"]');
		await expect(paused).toContainText(k.pausedLead + k.pausedBody(NAME.peak));
		await expect(alex.locator('[data-region="phase-now"]')).toContainText(k.stays);
		// Late night comes due while auto is off; once auto is back, the clock asks for it.
		await put(alex, '/api/room/settings', { patch: { phasePeakAt: 0, phaseLateAt: 1 } });
		await paused.getByRole('button', { name: k.autoBack }).click();
		await expect(toastSaying(alex, k.toastAuto)).toBeVisible();
		await expect(paused).toHaveCount(0);
		await expect(prompt(alex, 'late')).toBeVisible(TICK);
	});

	test.describe('with a song on stage', () => {
		test.use({
			demoLibrary: [[...DEMO_LIBRARY, { file: 'flow11-song.wav', seconds: 20, hz: [220] }], { scope: 'test' }]
		});

		test('The change lands between songs, never mid-song: a pick made while Jo sings waits for the song’s end', async ({
			world
		}) => {
			test.setTimeout(180_000);
			const { alex, sam, tv } = await night(world, { phasePeakAt: NEVER - 1, phaseLateAt: NEVER });
			await startFakeWorker(world, { seconds: 20 });
			const jo = await world.openPhone('Jo');
			await readySong(world, jo, 'flow11-song');
			await queueReady(jo, 'flow11-song');
			await expect(sam.locator('[data-region="nowbar"]')).toContainText('Jo', { timeout: 30_000 });
			await alex.goto('/room/phases');
			const peak = alex.locator('[data-region="phase-pick"] button[data-phase="peak"]');
			await peak.click();
			await expect(peak).toHaveAttribute('aria-pressed', 'true');
			// Mid-song: the room, the TV and the singer stay in Warm-up.
			await expect(alex.locator('[data-region="phase-now"] .sign')).toHaveText(NAME.warmup);
			// The pressed card and the room differ, so the plate shows the phase still on (#4788).
			await expect(alex.locator('[data-region="phase-now"] .sign')).toBeVisible();
			expect(await tvPhase(tv)).toBe('warmup');
			expect(await phaseOn(jo)).toBe('warmup');
			// The song ends: everyone changes together.
			await allIn('peak', [alex, sam, jo], tv, { timeout: 60_000 });
		});
	});

	test('Reduced motion on: the colour changes, nothing moves (no veil fades on the TV)', async ({ world }) => {
		const { alex, sam, tv } = await night(world, { phasePeakAt: NEVER - 1, phaseLateAt: NEVER });
		await tv.emulateMedia({ reducedMotion: 'reduce' });
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await allIn('warmup', [sam], tv);
		// Every veil the TV mounts, and whether it shows: it lives 320 ms, so it is caught as it mounts.
		await tv.evaluate(() => {
			const w = window as unknown as { __veils: string[] };
			w.__veils = [];
			new MutationObserver(() => {
				for (const el of document.querySelectorAll<HTMLElement>('[data-veil]'))
					if (!el.dataset.seen) {
						el.dataset.seen = '1';
						w.__veils.push(getComputedStyle(el).display);
					}
			}).observe(document.body, { childList: true, subtree: true });
		});
		await put(alex, '/api/room/phase', { phase: 'late' });
		await allIn('late', [sam], tv);
		const veils = await tv.evaluate(() => (window as unknown as { __veils: string[] }).__veils);
		expect(veils, 'the change mounted its veil, which reduced motion hides').toEqual(['none']);
		const moving = await sam.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
		expect(moving, 'nothing on the phone animates').toBe(0);
	});
});
