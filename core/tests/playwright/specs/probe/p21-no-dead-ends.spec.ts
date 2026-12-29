// P21 — NO DEAD ENDS. A turn whose karaoke can never be made must read the same on every screen within seconds:
// the new TV, and the singer's Now bar and own row in the line (D-11, D-12). Two ways to get there, one test each:
// a worker that fails the stems job, and no worker at all (the server marks the job unservable on first sight).
//
// THE SERVER'S FRAME STARTS THE CLOCK. Each test waits for the delta that says the song can't be made or the turn is
// held, off its own socket, then gives the screens 5s to agree. Before the /api/process ordering fix, the no-worker case drew
// "Making karaoke… 0%" for the whole 120s TTL on a job the server had already given up on.
//
// `NDE_SHOTS=<dir>` writes the TV, the singer's line and the other phone's home as PNGs, pass or fail, which is
// how the before/after evidence for this change was taken.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, readySong } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { soundOn } from '../../world/tv-room';
import { en } from '$lib/copy/en';
import { t } from '$lib/copy/en-tv-screens';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { HELLO, deltasIn } from '../../world/frames';
import type { Delta } from '$lib/contract';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

const AGREE_MS = 5_000;

/** The new TV, sound on so T-07 never stands in for the screen under test. */
async function openTv(world: World): Promise<Page> {
	const page = await world.openTv();
	await page.addInitScript(soundOn);
	await page.reload();
	return page;
}

const cant = (d: Delta) => d.type === 'song.upsert' && d.song.state === 'cant';
const held = (d: Delta) => d.type === 'turn.upsert' && d.turn.status === 'held';
/** The making failed, as either the song or the turn says it. */
const failedAny = (d: Delta) => cant(d) || (d.type === 'turn.upsert' && d.turn.status === 'failed');

/** Resolves on the first delta from now on that `done` accepts. The test makes one song, so any song or turn will do. */
async function awaitStatus(
	baseURL: string,
	done: (d: Delta) => boolean
): Promise<{ wait: Promise<void>; close: () => void }> {
	const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=phone`);
	await new Promise<void>((resolve, reject) => {
		ws.once('open', () => resolve());
		ws.once('error', (err) => reject(err));
	});
	// A socket hears the room only after its hello is answered (D-01).
	ws.send(HELLO);
	const wait = new Promise<void>((resolve) => {
		ws.on('message', (raw: Buffer | string) => {
			if (deltasIn(raw).some(done)) resolve();
		});
	});
	return { wait, close: () => ws.close() };
}

/** A YouTube hit, as in the replay that found this: the box has no ffmpeg to index the seeded library with. The row
 * must NAME the query — the box is debounced, so the previous query's rows can still be on screen. Returns its title. */
async function sing(phone: Page, query: string, names: RegExp): Promise<string> {
	await openBrowseFromHome(phone);
	await phone.locator(SEL.search).fill(query);
	const row = phone
		.locator(SEL.songRow)
		.filter({ hasText: names })
		.filter({ has: phone.locator(SEL.singAction) })
		.first();
	const title = ((await row.locator(SEL.rowTitle).first().textContent()) ?? '').trim();
	await row.locator(SEL.singAction).press('Enter');
	return title;
}

async function shoot(label: string, pages: Record<string, Page>): Promise<void> {
	const dir = process.env.NDE_SHOTS;
	if (!dir) return;
	mkdirSync(dir, { recursive: true });
	for (const [name, page] of Object.entries(pages)) await page.screenshot({ path: join(dir, `${label}-${name}.png`) });
}

/* The singer's own row in the line (G-20, C-ROW-08) and its two ways on; the Now bar over every page (C1). */
const NOW_BAR = '[data-region="nowbar"]';
const mineRow = (p: Page) => p.locator('[data-line-row]', { hasText: /caroline/i }).first();
const rowFix = (p: Page) => p.locator('[data-region="row-fix"]');

/** ENC-NGBE-090: on a phone `/line` is Now, whose line has Maya's row but no Now bar, so her bar is read from a second
 *  tab of hers on Discover. */
async function barOf(maya: Page): Promise<Page> {
	const bar = await maya.context().newPage();
	await bar.goto('/');
	await bar.locator(NOW_BAR).first().waitFor({ state: 'visible', timeout: 15_000 });
	return bar;
}

/** The screens the singer and the room look at, read together so a failure prints all of them: the TV, Maya's row on
 *  Now's line (`maya`, at `/line`), and her Now bar (`bar`, at `/`). */
async function screens(tv: Page, maya: Page, bar: Page) {
	const text = async (p: Page, sel: string) =>
		(
			await p
				.locator(sel)
				.first()
				.textContent({ timeout: 1_000 })
				.catch(() => null)
		)?.trim() ?? '';
	return {
		tv: await text(tv, 'main.scene').then((s) => s.replace(/\s+/g, ' ')),
		mayaBar: await text(bar, NOW_BAR),
		mayaRow:
			(
				await mineRow(maya)
					.textContent({ timeout: 1_000 })
					.catch(() => null)
			)?.trim() ?? ''
	};
}

// The new TV says a making failed on T-05 for its 3 s hold (checked as the frame lands), then the lobby drops the turn:
// what lasts is that it never promises the song.
const FAILED = {
	tv: expect.not.stringContaining(t.tv.t05.hero),
	mayaBar: expect.stringContaining(en.nowbar.cantMake),
	mayaRow: expect.stringContaining(en.nowbar.cantMake)
};
const NO_MAKER = {
	tv: expect.stringContaining(t.tv.box.maker),
	mayaBar: expect.stringContaining(en.nowbar.held),
	mayaRow: expect.stringContaining(en.line.minePick)
};

for (const scenario of ['failing stems', 'no worker'] as const) {
	test(`a turn nobody can make reads the same on the TV, the Now bar and the line (${scenario})`, async ({ world }) => {
		// `fetch:ytdlp` is what a YouTube source routes as; the fake fetch writes a tone, then stems fails.
		const worker =
			scenario === 'failing stems'
				? await startFakeWorker(world, { fail: 'stems', slowMs: 150, capabilities: ['fetch:ytdlp', 'stems', 'align'] })
				: null;
		try {
			const tv = await openTv(world);
			const maya = await world.openPhone('Maya');
			const theo = await world.openPhone('Theo');
			// Failing stems: the song can't be made. No worker: the turn is held until one can make it (D-12).
			const watch = await awaitStatus(world.baseURL, scenario === 'failing stems' ? cant : held);
			try {
				await sing(maya, 'sweet caroline', /caroline/i);
				await watch.wait;
				if (scenario === 'failing stems')
					await expect(tv.locator('[data-screen="T-05"] .making[data-state="error"]')).toContainText(
						t.tv.t05.errorHero
					);
				if (scenario === 'no worker') {
					// The search row the guest just tapped claims no work nobody is doing (it reads Added, her pick), and
					// draws no progress bar: a bar near 0 reads as slow, not stopped.
					const row = maya
						.locator(SEL.songRow)
						.filter({ hasText: /caroline/i })
						.first();
					await expect(row).not.toContainText('Making karaoke');
					await expect(row.locator('[aria-label="Process progress"]')).toHaveCount(0);
				}
				await maya.goto('/line');
				const bar = await barOf(maya);
				const label = scenario === 'failing stems' ? 'failed' : 'no-worker';
				const expected = scenario === 'failing stems' ? FAILED : NO_MAKER;
				try {
					// With no worker the phones say "held" once the hub's 10 s boot grace (MAKER_GRACE_MS) has run out.
					await expect
						.poll(() => screens(tv, maya, bar), {
							timeout: scenario === 'no worker' ? 20_000 : AGREE_MS,
							message: `screens disagree (${scenario})`
						})
						.toEqual(expected);
					// The ways on are on her row: Try again and Pick another when the making failed; Pick another alone when
					// nothing can make songs (D-12), since a retry would only wait for a maker too.
					await expect(rowFix(maya).getByRole('button')).toHaveText(
						scenario === 'failing stems' ? [en.state.tryAgain, en.line.minePick] : [en.line.minePick]
					);
					// The Now bar never says "You're next" for a song that can't start.
					await expect(bar.locator(NOW_BAR)).not.toContainText(en.nowbar.youreNext);
					if (scenario === 'failing stems') {
						// With a maker the hold ends at the worker's first making status, well inside its 1.5s ceiling: the
						// room's real answer is never masked by a stalled look the server did not report.
						const again = await awaitStatus(world.baseURL, cant);
						// Every frame from the tap to the verdict: the row keeps both buttons, so its height never moves.
						await maya.evaluate(() => {
							const w = window as unknown as { __rows: { buttons: number; h: number }[] };
							w.__rows = [];
							const t0 = performance.now();
							const sample = () => {
								const row = document.querySelector('[data-line-row].err') as HTMLElement | null;
								w.__rows.push({
									buttons: row?.querySelectorAll('[data-region="row-fix"] button').length ?? 0,
									h: Math.round(row?.getBoundingClientRect().height ?? 0)
								});
								if (performance.now() - t0 < 1_000) requestAnimationFrame(sample);
							};
							requestAnimationFrame(sample);
						});
						const tapped = Date.now();
						try {
							await rowFix(maya).getByRole('button', { name: en.state.tryAgain }).click();
							await again.wait;
						} finally {
							again.close();
						}
						// The worker took the job and failed it again, well before the ceiling: the row already says so.
						expect(Date.now() - tapped).toBeLessThan(1_200);
						await expect(mineRow(maya)).toContainText(en.nowbar.cantMake, { timeout: 250 });
						await maya.waitForTimeout(1_100);
						const rows = await maya.evaluate(
							() => (window as unknown as { __rows: { buttons: number; h: number }[] }).__rows
						);
						expect(Math.min(...rows.map((r) => r.buttons)), 'the buttons vanished during the hold').toBe(2);
						expect(new Set(rows.map((r) => r.h)).size, `the row changed height: ${JSON.stringify(rows)}`).toBe(1);
					}
					// A phone and a TV that load now learn it from the snapshot, not from a frame they missed.
					await Promise.all([maya.reload(), bar.reload(), tv.reload()]);
					await expect
						.poll(() => screens(tv, maya, bar), { timeout: AGREE_MS, message: 'a reload lost the verdict' })
						.toEqual(expected);
				} finally {
					await shoot(label, { tv, 'maya-line': maya, 'maya-home': bar, 'theo-home': theo });
				}
			} finally {
				watch.close();
			}
		} finally {
			await worker?.stop();
		}
	});
}

/** Every screen a guest can be looking at, whole-page, for the three lines a no-maker room must never print. */
async function untruths(pages: Record<string, Page>): Promise<Record<string, string[]>> {
	const out: Record<string, string[]> = {};
	for (const [name, p] of Object.entries(pages)) {
		const text = (await p.locator('body').innerText()).toLowerCase();
		const hits = ['making karaoke', 'takes a minute', "we'll make"].filter((s) => text.includes(s));
		if (hits.length) out[name] = hits;
	}
	return out;
}

// D-12 (#2385): with no maker in the room a song is HELD, not failed at the unservable TTL, and its clock restarts
// until a maker connects. A 20 s TTL takes the song past it in well under the real 120 s; it stays above the hub's
// 10 s boot grace (MAKER_GRACE_MS), inside which the room still reads as able to make songs.
const HELD_TTL_MS = 20_000;
test.describe(() => {
	test.use({ coreEnv: { ENCORE_UNSERVABLE_TTL_MS: String(HELD_TTL_MS) } });

	test('past the TTL with no maker, the song is held: every screen says "no maker", live and after a reload; a maker then makes it', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const tv = await openTv(world);
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		let bar = maya;
		const agree = async (why: string, timeout = AGREE_MS) =>
			expect.poll(() => screens(tv, maya, bar), { timeout, message: why }).toEqual(NO_MAKER);

		const heldWatch = await awaitStatus(world.baseURL, held);
		const failed = await awaitStatus(world.baseURL, failedAny);
		let failedSeen = false;
		void failed.wait.then(() => (failedSeen = true));
		try {
			await sing(maya, 'sweet caroline', /caroline/i);
			await heldWatch.wait;
			await maya.goto('/line');
			bar = await barOf(maya);
			// From the moment the room says it has no maker, past one and a half TTLs: a song the TTL still failed
			// would have done so by now. The hub's boot grace (10 s) runs out first.
			await agree('the room never said it has no maker', 20_000);
			await maya.waitForTimeout(HELD_TTL_MS * 1.5);
			expect(failedSeen, 'a song with no maker failed at the TTL instead of being held (D-12)').toBe(false);
		} finally {
			heldWatch.close();
		}

		// 1. Live, then reloaded: every screen says the room has no maker, and the held row never says it failed.
		await agree('past the TTL, a live screen lost the no-maker cause');
		await Promise.all([maya.reload(), bar.reload(), theo.reload(), tv.reload()]);
		await agree('a reload past the TTL lost the no-maker cause');
		await expect(mineRow(maya)).not.toContainText(en.nowbar.cantMake);
		// Theo's Sing tab, searching the held song: nothing on it claims it is being made.
		await openBrowseFromHome(theo);
		await theo.locator(SEL.search).fill('sweet caroline');
		await theo
			.locator(SEL.songRow)
			.filter({ hasText: /caroline/i })
			.first()
			.waitFor();
		await expect.poll(() => untruths({ tv, maya, theo }), { timeout: AGREE_MS }).toEqual({});
		await shoot('held-past-ttl', { tv, 'maya-line': maya, 'theo-sing': theo });

		// 2. A maker joins: the held song is made, and no screen says "no maker" or that it didn't work.
		const worker = await startFakeWorker(world, { slowMs: 150, capabilities: ['fetch:ytdlp', 'stems', 'align'] });
		try {
			await expect
				.poll(async () => Object.values(await screens(tv, maya, bar)).join(' | '), {
					timeout: 30_000,
					message: 'a maker joined and a screen still says no maker'
				})
				.not.toMatch(/Can't make|didn't work|Couldn't make|Held/);
			expect(failedSeen, 'the held song failed instead of being made').toBe(false);
		} finally {
			failed.close();
			await worker.stop();
		}
	});
});

test.describe(() => {
	// A fifth song, so three can be ready for Discover's shelf while Maya's and Theo's picks are still to be made.
	test.use({ demoLibrary: [[...DEMO_LIBRARY, { file: 'take-on-me.wav', seconds: 8, hz: [330] }], { scope: 'test' }] });

	test('Pick another swaps the song and keeps the spot ahead of a later singer', async ({ world }) => {
		const tv = await openTv(world);
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		// A ready song to swap in: Discover's shelf is where swap mode picks from (G-21), so it is made first. Ready
		// tonight shows only with three ready songs or more (SHELF_MIN).
		const good = await startFakeWorker(world);
		let picked: string;
		try {
			picked = await readySong(world, maya, 'prayer');
			await readySong(world, maya, 'believin');
			await readySong(world, maya, 'take-on-me');
		} finally {
			await good.stop();
		}
		const worker = await startFakeWorker(world, {
			fail: 'stems',
			slowMs: 150,
			capabilities: ['fetch:ytdlp', 'stems', 'align']
		});
		try {
			const failed = await awaitStatus(world.baseURL, cant);
			try {
				await sing(maya, 'sweet caroline', /caroline/i);
				await failed.wait;
			} finally {
				failed.close();
			}
			// Theo queues AFTER Maya's song died. A remove-and-re-add would put Maya behind him.
			const theoTitle = await sing(theo, 'bohemian rhapsody', /bohemian/i);
			await maya.goto('/line');
			await rowFix(maya).getByRole('button', { name: en.line.minePick }).click();
			// Discover in swap mode for that turn (no `?replace=` any more): its plate names the song being swapped.
			await maya.waitForURL((u) => u.pathname === '/');
			await expect(maya.locator('[data-region="swap-plate"]')).toContainText(/caroline/i);
			await shoot('pick-another', { 'maya-home': maya });
			await maya
				.getByRole('button', { name: new RegExp(`^Add ${picked}`) })
				.first()
				.click();
			// The picked song takes the same turn, still ahead of Theo's: it is ready and nothing is on stage, so Maya
			// sings it now, and Theo's turn still waits in the line.
			const stage = tv.locator('[data-screen="T-04"]');
			await expect(stage).toContainText(/Maya/, { timeout: 30_000 });
			await expect(stage).toContainText(picked);
			await theo.goto('/line');
			await expect(theo.locator('[data-line-row]', { hasText: new RegExp(theoTitle, 'i') })).toBeVisible({
				timeout: AGREE_MS
			});
			await shoot('pick-another', { tv, 'theo-line-after': theo });
		} finally {
			await worker.stop();
		}
	});
});

// A file-backed DB, so the restarted core boots the same room, queue and job rows.
test.describe(() => {
	test.use({ coreEnv: { ENCORE_EPHEMERAL: '0' } });

	test('a core restart mid-making, with no worker after it: live screens read what a reload reads', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const tv = await openTv(world);
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		// A worker that takes the song to a making stage and then sits there.
		const worker = await startFakeWorker(world, { slowMs: 60_000, capabilities: ['fetch:ytdlp', 'stems', 'align'] });
		try {
			await sing(maya, 'sweet caroline', /caroline/i);
			await maya.goto('/line');
			await expect(mineRow(maya)).toBeVisible({ timeout: AGREE_MS });
		} finally {
			await worker.stop();
		}
		const bar = await barOf(maya);
		// The host reboots: core comes back on the same port and DB, and no worker does. Its boot sweep says
		// "unservable" once, before any phone or the TV has reconnected; only their re-read can learn it.
		await world.core.restart();
		await expect
			.poll(() => screens(tv, maya, bar), {
				timeout: 20_000,
				message: 'after the restart, live screens kept the old word'
			})
			.toEqual(NO_MAKER);
		await shoot('restart-live', { tv, 'maya-line': maya, 'maya-home': bar, 'theo-home': theo });
		await Promise.all([maya.reload(), bar.reload(), theo.reload(), tv.reload()]);
		await expect
			.poll(() => screens(tv, maya, bar), { timeout: AGREE_MS, message: 'a reload after the restart disagrees' })
			.toEqual(NO_MAKER);
	});
});
