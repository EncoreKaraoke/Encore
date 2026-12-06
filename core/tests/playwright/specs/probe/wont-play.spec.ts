// Proposal 11: a song that won't play never stalls the room. Maya is singing, Theo is next, Ana after him. Maya taps
// skip and Theo's song fails one way or another; within the watchdog's 8 s the TV says whose song it was, Ana is
// singing, and Theo's turn is still queued in the spot it held. Theo alone gets Try again and Pick another on it: his
// held row on the Queue when his song never started, G-25 Song didn't play on `/turn` when it did (the old sheet went
// with ENC-TURN-090), and his Try again makes his song the next one.
// The evidence run on main (encore/evidence/p11): a dead file was marked `done` like a song he sang, and a rejected
// play() sat on "This song won't play" for the full 30 s.
// On the new TV: the notice is T-06's band, the "Now singing" card is T-03 (the intro, which a live room's song sits
// in for its 5 s before it plays), the song is the page's one detached element, and "Tap anywhere" is T-07. Its
// watchdog runs on the element's own `waiting`/`stalled`/`error`, and it loads no song ahead (no warmed slot).
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { HELLO, legacyEvents } from '../../world/frames';
import { backToSongs, openBrowseFromHome, openQueue, queueReady, transportTap } from '../../world/actors';
import { autoplayIsBlocked, requireActivationForPlayback } from '../../world/autoplay';
import { readMaster, serverPlayback } from './audio-probe-support';
import type { Page, TestInfo } from '@playwright/test';
import type { World } from '../../world/fixtures';
import type { QueueEntry } from '$lib/contract';

test.setTimeout(180_000);
test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

/** T-06's band, and its words for `who` ("Theo's song couldn't play. Theo is picking another."). */
const NOTICE = SEL.tvBandFailed;
const couldnt = (who: string) => `${who}'s song couldn't play`;
/** T-03's sign, which names who sings next, and T-04's top band, which names who is singing. */
const CARD = `${SEL.tvIntro} ${SEL.tvIntroSign}`;
const STAGE_BAND = `${SEL.tvStage} header.band`;
/** T-07 (Tap for sound). */
const TAP = '[data-screen="T-07"]';

async function readyId(world: World, phone: Page, query: string): Promise<string> {
	const track = await world.awaitDemoTrack(query);
	const res = await phone.request.post('/api/process', { data: { mediaId: track.id } });
	if (!res.ok()) throw new Error(`/api/process refused "${track.title}": ${res.status()}`);
	await expect
		.poll(
			async () => {
				const body = (await phone.request.get('/api/library').then((r) => r.json())) as {
					library: { id: string; instrumentalRef?: string | null }[];
				};
				return body.library.some((m) => m.id === track.id && !!m.instrumentalRef);
			},
			{ timeout: 60_000, message: `"${track.title}" never reached ready` }
		)
		.toBe(true);
	return track.id;
}

type Sync = { entries: QueueEntry[]; singers?: { id: string; displayName: string }[] };
/** The server's queue, read over its own socket, so no screen is the witness for what the server holds. */
async function serverQueue(baseURL: string): Promise<QueueEntry[]> {
	return (await serverSync(baseURL)).entries;
}
/** Theo's ONE entry. Found by singer, not by "current after the skip": a dead file is past him before that read. */
async function theoEntry(baseURL: string): Promise<QueueEntry | undefined> {
	const sync = await serverSync(baseURL);
	const theo = sync.singers?.find((s) => s.displayName === 'Theo')?.id;
	return sync.entries.find((e) => e.singerId === theo);
}
function serverSync(baseURL: string): Promise<Sync> {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=probe`);
		const timer = setTimeout(() => reject(new Error('no queue:sync within 5 s')), 5_000);
		ws.onopen = () => ws.send(HELLO);
		ws.onmessage = (ev: MessageEvent) => {
			for (const e of legacyEvents(ev.data) as ({ type: string } & Partial<Sync>)[]) {
				if (e.type !== 'queue:sync' || !e.entries) continue;
				clearTimeout(timer);
				ws.close();
				resolve({ entries: e.entries, singers: e.singers });
				return;
			}
		};
	});
}
/** What PAINTS, frame by frame: per label, the wall-clock ms of the first animation frame it was on screen, how many
 *  frames it was, and its first and last frames on the page's clock (`performance.now()`). A MutationObserver would
 *  count a node that came and went inside one task and never painted. */
interface Seen {
	at: number;
	frames: number;
	perfFirst: number;
	perfLast: number;
}
async function sampleFrames(page: Page, watch: Record<string, [selector: string, text: string]>): Promise<void> {
	await page.evaluate((watch) => {
		const w = window as unknown as { seen: Record<string, Seen> };
		w.seen = {};
		const tick = () => {
			for (const [label, [sel, text]] of Object.entries(watch)) {
				if (!document.querySelector(sel)?.textContent?.includes(text)) continue;
				const now = performance.now();
				const hit = (w.seen[label] ??= { at: Date.now(), frames: 0, perfFirst: now, perfLast: now });
				hit.perfLast = now;
				hit.frames++;
			}
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	}, watch);
}
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Record<string, Seen> }).seen);
/* The singers watch from the old Queue (ENC-TURN-090 deleted the old tabs' flood and Song didn't play sheet): your
   card turning up is "You're up", and a held row's Pick another is the failure. A song that STARTED took its singer's
   phone to `/turn` (G-24), so its failure is G-25 Song didn't play there, with the same two ways back. */
const UP = `${SEL.queueMyCard}.up`;
const G25 = '[data-screen="G-25"]';
const HELD = `[data-testid="row-pick-another"], ${G25}`;
/** Theo's held turn wherever it shows: the Queue's row, or G-25. */
const heldTurn = (page: Page) => page.locator(`${SEL.queueRow}:has-text("believin"), ${G25}`).first();
const retryOn = (page: Page) =>
	page.locator(
		`${SEL.queueRow}:has-text("believin") [data-testid="row-retry"], ${G25} button:has-text("Try this one again")`
	);
const pickOn = (page: Page) =>
	page.locator(
		`${SEL.queueRow}:has-text("believin") [data-testid="row-pick-another"], ${G25} button:has-text("Pick another song")`
	);

/** Every start of the TV's song element, with when and what. The element is off the DOM, so it is read through the
 *  fixture build's `encStageAudio` (stage/stageAudio.ts), which exists once the first song has played. */
async function recordStarts(page: Page): Promise<void> {
	await page.evaluate(() => {
		const w = window as unknown as { starts: { at: number; src: string }[] };
		w.starts = [];
		const el = (globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio?.el;
		if (!el) throw new Error('no stage element to record: no song has played on this TV yet');
		el.addEventListener('playing', () => w.starts.push({ at: Date.now(), src: el.currentSrc }));
	});
}
/** Counts the TV's reloads of a song: `load()` is called only by the watchdog's one retry (setting `src` is not it). */
async function countReloads(tv: Page): Promise<void> {
	await tv.evaluate(() => {
		const w = window as unknown as { reloads: number };
		w.reloads = 0;
		const load = HTMLMediaElement.prototype.load;
		HTMLMediaElement.prototype.load = function () {
			w.reloads++;
			return load.call(this);
		};
	});
}
const reloads = (tv: Page) => tv.evaluate(() => (window as unknown as { reloads: number }).reloads);
/** The TV's song element, playing, and not Theo's. */
const playingOther = async (tv: Page, theoMedia: string) => {
	const m = await readMaster(tv);
	return !!m && !m.paused && !m.src.includes(theoMedia);
};
const starts = (page: Page) =>
	page.evaluate(() => (window as unknown as { starts: { at: number; src: string }[] }).starts);

const current = async (world: World) => (await serverPlayback(world.baseURL)).state.currentEntryId;

/** Theo's song, on the TV, refuses to start: play() rejects and the element stays paused. A tap cannot lift it. */
async function rejectPlayFor(tv: Page, mediaId: string) {
	await tv.evaluate((id) => {
		const orig = HTMLMediaElement.prototype.play;
		HTMLMediaElement.prototype.play = function () {
			if ((this.getAttribute('src') ?? '').includes(id))
				return Promise.reject(new DOMException('no supported sources', 'NotSupportedError'));
			return orig.call(this);
		};
	}, mediaId);
}

/** Once Theo's song has played `afterSec`, it stalls the way a dropped stream does: the element pauses on its own and
 *  says `waiting`, as it does when its buffer runs dry. `sticky` (a dead connection) also hangs every later request
 *  for his file, so the TV's one reload gets nothing; otherwise the reload fetches it again (a wifi hiccup). */
async function stallFor(tv: Page, mediaId: string, afterSec: number, sticky: boolean) {
	let dead = false;
	if (sticky) await tv.route(`**/*${mediaId}*`, (route) => (dead ? new Promise<void>(() => {}) : route.continue()));
	await tv.exposeFunction('probeStalled', () => void (dead = true));
	await tv.evaluate(
		({ id, afterSec }) => {
			const w = window as unknown as { stalledAt?: number; probeStalled: () => void };
			const poll = setInterval(() => {
				const el = (globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio?.el;
				if (!el || el.paused || !(el.getAttribute('src') ?? '').includes(id) || el.currentTime < afterSec) return;
				clearInterval(poll);
				w.stalledAt = el.currentTime;
				w.probeStalled();
				// The playhead stops, then the element says `waiting`: the page's watchdog starts on that event alone.
				HTMLMediaElement.prototype.pause.call(el);
				el.dispatchEvent(new Event('waiting'));
			}, 50);
		},
		{ id: mediaId, afterSec }
	);
}

/** Maya singing, Theo next with `theoMedia`, Ana after. `breakIt` runs on the TV before Theo is queued, so his
 *  pre-warm meets the broken file too: a skip plays a warmed song from its buffer (#1258), and a file broken only
 *  after that buffer filled would never fail. */
async function room(world: World, breakIt?: (tv: Page, theoMedia: string) => Promise<void>) {
	const maya = await world.openPhone('Maya');
	const theo = await world.openPhone('Theo');
	const ana = await world.openPhone('Ana');
	await readyId(world, maya, 'caroline');
	const theoMedia = await readyId(world, maya, 'believin');
	await readyId(world, maya, 'prayer');
	const tv = await world.openTv();
	await countReloads(tv);
	await queueReady(maya, 'caroline');
	await breakIt?.(tv, theoMedia);
	await queueReady(theo, 'believin');
	await queueReady(ana, 'prayer');
	// Theo waits on his turn (`/turn`: On deck, You're up, then G-25 when his song fails), Ana on the old Queue.
	await theo.goto('/turn');
	await openQueue(ana);
	// Maya's song on stage (past its intro): the stage element exists from here on.
	await expect(tv.locator(STAGE_BAND)).toContainText('Maya', { timeout: 30_000 });
	await expect.poll(async () => (await readMaster(tv))?.paused, { timeout: 15_000 }).toBe(false);
	const mayaId = await current(world);
	return { maya, theo, ana, tv, theoMedia, mayaId };
}

async function skipMaya(
	world: World,
	{ maya, tv, theo, mayaId }: { maya: Page; tv: Page; theo: Page; mayaId: string | null }
): Promise<{ t0: number; theoId: string }> {
	const theoId = (await theoEntry(world.baseURL))!.id;
	await sampleFrames(tv, {
		notice: [NOTICE, couldnt('Theo')],
		cardAna: [CARD, 'Ana'],
		cardTheo: [CARD, 'Theo'],
		// His song is up on the stage: the TV loads it from here, after his intro.
		stageTheo: [STAGE_BAND, 'Theo']
	});
	await sampleFrames(theo, { didntPlay: [HELD, ''] });
	await recordStarts(tv);
	await transportTap(maya, 'skip');
	const t0 = Date.now();
	// Back to Songs, where she was before the transport moved to Queue: Queue's list shows Theo's held turn by design.
	await backToSongs(maya);
	await expect.poll(() => current(world), { timeout: 10_000 }).not.toBe(mayaId);
	return { t0, theoId };
}

/** Stills for the PR: one PNG per page, named `<step>-<page>.png` in the test's output folder. */
type Shoot = (step: string, pages: Record<string, Page>) => Promise<unknown>;
const shooter =
	(testInfo: TestInfo): Shoot =>
	(step, pages) =>
		Promise.all(Object.entries(pages).map(([n, p]) => p.screenshot({ path: testInfo.outputPath(`${step}-${n}.png`) })));

/** The moment the room moved on, and everything every screen and the server say about it. */
async function expectMovedOn(
	world: World,
	r: Awaited<ReturnType<typeof room>>,
	theoId: string,
	t0: number,
	shoot?: Shoot
) {
	const notice = r.tv.locator(NOTICE);
	// Theo's intro (T-03, 5 s) comes before his song is tried, so the wait is the intro plus the 8 s watchdog.
	await expect(notice).toContainText(couldnt('Theo'), { timeout: 20_000 });
	// The room's words, never the browser's. (The old notice's "- Up next" over the next singer has no equivalent:
	// T-06's band says who is picking another, and T-03 then names who sings.)
	await expect(notice).toContainText(`${couldnt('Theo')}. Theo is picking another.`);
	await expect(notice).not.toContainText(/Error|NotSupported|track would not play/);
	if (shoot) {
		await r.theo.locator(HELD).waitFor();
		await r.tv.waitForTimeout(800); // past the takeover's fade-in (--motion-slow), well inside the 4 s notice
		await shoot('failed', { tv: r.tv, theo: r.theo, ana: r.ana });
		const size = r.theo.viewportSize()!;
		await r.theo.setViewportSize({ width: 320, height: 568 });
		await shoot('failed-320', { theo: r.theo });
		await r.theo.setViewportSize(size);
	}
	await expect
		.poll(async () => (await seen(r.tv)).notice?.at, { message: 'no frame painted the notice' })
		.toBeDefined();
	const noticeAt = (await seen(r.tv)).notice!.at;
	// From his song coming up on the stage (after its intro); from the skip only if the stage never painted him.
	const failedAfterMs = noticeAt - ((await seen(r.tv)).stageTheo?.at ?? t0);
	await expect
		.poll(async () => (await serverQueue(world.baseURL)).find((e) => e.id === theoId)?.status)
		.toBe('picking');
	const q = await serverQueue(world.baseURL);
	const theoEntry = q.find((e) => e.id === theoId)!;
	const anaEntry = q.find((e) => e.singerId !== theoEntry.singerId && e.status === 'playing');
	// HIS SPOT: still ahead of Ana's, who is singing now.
	expect(anaEntry).toBeDefined();
	expect(theoEntry.rotationSeq).toBeLessThan(anaEntry!.rotationSeq);
	await expect(r.ana.locator(SEL.npStripWho)).toHaveText('Ana');
	// HELD while the notice says she is up next: the room is paused and the TV's song has not moved.
	for (const at of [1_000, 3_000]) {
		await r.tv.waitForTimeout(Math.max(0, at - (Date.now() - noticeAt)));
		await expect(notice).toBeVisible();
		// Read NOW, not polled. (The old lower-third check has no equivalent: the new TV has no lower-third.)
		expect((await serverPlayback(world.baseURL)).state.isPlaying, `room playing ${at} ms into the notice`).toBe(false);
		expect(await playingOther(r.tv, r.theoMedia), `Ana's song playing ${at} ms into the notice`).toBe(false);
	}
	// After the notice, ONE handoff to Ana. The new TV puts her screen up under the band at once (her T-03 when her
	// phone sent start, else her stage), so the hold is read off her song: heard only once the whole notice is done.
	await expect(r.tv.locator(`${CARD}, ${STAGE_BAND}`, { hasText: 'Ana' }).first()).toBeVisible({ timeout: 8_000 });
	await expect(notice).toBeHidden({ timeout: 8_000 });
	// NOT EVEN FOR A ROUND TRIP: the 1 s and 3 s reads above can't see a few ms of audio; every start since the skip can.
	const early = (await starts(r.tv)).filter((s) => !s.src.includes(r.theoMedia) && s.at < noticeAt + 3_800);
	expect(early, 'a song other than Theo’s started under the notice').toEqual([]);
	await expect.poll(() => serverPlayback(world.baseURL).then((p) => p.state.isPlaying), { timeout: 15_000 }).toBe(true);
	await expect.poll(async () => (await readMaster(r.tv))?.currentTime ?? 0, { timeout: 10_000 }).toBeGreaterThan(0.2);
	// THEO'S PHONE SAYS SO (PR 2): his held row, or G-25 when his song had started, with both ways back; it came up
	// with the failure, inside the 8 s.
	await expect(heldTurn(r.theo)).toContainText(/Didn’t play|Your song couldn’t play/);
	const theoUp = (await seen(r.tv)).stageTheo?.at ?? t0; // past his intro, as for the notice
	expect((await seen(r.theo)).didntPlay!.at - theoUp, 'Theo’s held turn within 8 s of his song coming up').toBeLessThan(
		10_000
	);
	await expect(retryOn(r.theo)).toBeVisible();
	await expect(pickOn(r.theo)).toBeVisible();
	await expect(r.theo.locator(UP)).toHaveCount(0);
	// Other phones get no way back: the TV tells the room, and their queue reads "Didn't play".
	for (const p of [r.maya, r.ana]) await expect(p.locator('[data-testid="row-retry"], ' + HELD)).toHaveCount(0);
	expect(await r.maya.locator('body').innerText()).not.toMatch(/wouldn.t play|didn.t play/i);
	return failedAfterMs;
}

/** The server's own up-next (what the TV preloads), read over a probe socket like `serverSync`. */
function serverUpNext(baseURL: string): Promise<string | null> {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=probe`);
		const timer = setTimeout(() => reject(new Error('no nowplaying:changed within 5 s')), 5_000);
		ws.onopen = () => ws.send(HELLO);
		ws.onmessage = (ev: MessageEvent) => {
			for (const e of legacyEvents(ev.data) as { type: string; upNext?: { id: string } | null }[]) {
				if (e.type !== 'nowplaying:changed') continue;
				clearTimeout(timer);
				ws.close();
				resolve(e.upNext?.id ?? null);
				return;
			}
		};
	});
}

/** Theo taps Try again on his held turn: the hold lifts and his song is the next one, from the spot it kept. */
async function tryAgain(world: World, r: Awaited<ReturnType<typeof room>>, theoId: string) {
	await retryOn(r.theo).click();
	await expect.poll(async () => (await serverQueue(world.baseURL)).find((e) => e.id === theoId)?.status).toBe('queued');
	await expect.poll(() => serverUpNext(world.baseURL), { message: 'Theo’s song is up next' }).toBe(theoId);
	// His phone agrees: his one Try again is spent, so G-25 offers it no more (D-11).
	await expect(retryOn(r.theo)).toHaveCount(0);
	// Ana's song is cut short, and the room plays his next; Ana's 8 s fixture song may already have ended into his.
	if ((await current(world)) !== theoId) await transportTap(r.maya, 'skip');
}

test('a dead file: the TV says whose song it was at once, and Theo keeps his spot', async ({ world }, testInfo) => {
	const shoot = shooter(testInfo);
	const worker = await startFakeWorker(world);
	try {
		const r = await room(world, (tv, id) =>
			tv.route(`**/*${id}*`, (route) => route.fulfill({ status: 404, body: '' }))
		);
		const { t0, theoId } = await skipMaya(world, r);
		const ms = await expectMovedOn(world, r, theoId, t0, shoot);
		expect(ms, 'a file error fails at once, without waiting out the watchdog').toBeLessThan(3_000);
		// (The old TV's "not one frame of his card for a dead file" has no equivalent: the new TV loads no song ahead,
		// so his intro, T-03, shows before his file is tried, #1258.)
		// Try again plays it next; the file is still dead, so it fails again. Two plays (MAX_RETRIES 1, DL-BLD-69), and
		// now only Pick another is left.
		await tryAgain(world, r, theoId);
		await expect(r.tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 20_000 });
		await expect.poll(async () => (await theoEntry(world.baseURL))?.retries).toBe(1);
		await expect.poll(async () => (await theoEntry(world.baseURL))?.status).toBe('picking');
		await expect(r.tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 20_000 });
		await expect(pickOn(r.theo)).toBeVisible();
		await expect(retryOn(r.theo)).toHaveCount(0);
		await r.tv.waitForTimeout(800);
		await shoot('failed-twice', { tv: r.tv, theo: r.theo });
		const size = r.theo.viewportSize()!;
		await r.theo.setViewportSize({ width: 320, height: 568 });
		await shoot('failed-twice-320', { theo: r.theo });
		await r.theo.setViewportSize(size);
		// Pick another keeps his spot: Discover in swap mode for that turn (G-21; no `?replace=` any more), and the song
		// he adds takes the same turn.
		await pickOn(r.theo).click();
		await r.theo.waitForURL((u) => u.pathname === '/');
		await expect(r.theo.getByText(/Swapping .*believin/)).toBeVisible();
		// A ready song's Add on Discover's shelf, which in swap mode swaps the turn's song (leaving Discover would end
		// swap mode); it lands back on his turn.
		await r.theo
			.getByRole('button', { name: /^Add sweet-caroline/ })
			.first()
			.click();
		await r.theo.waitForURL((u) => u.pathname === '/turn');
		// The room is idle, so the swapped turn may start at once: back in the line means no longer `picking`.
		await expect
			.poll(async () => {
				const e = await theoEntry(world.baseURL);
				const picking = e?.status === 'picking';
				return e && { id: e.id, picking, retries: e.retries ?? 0, changed: e.mediaId !== r.theoMedia };
			})
			.toEqual({ id: theoId, picking: false, retries: 0, changed: true });
	} finally {
		await worker.stop();
	}
});

// A DEAD FILE THE WARM NEVER FINISHED: Theo's request is held from his pre-warm until Maya's skip, then answers 404. So
// "Now singing · Theo" may show for exactly one thing, the 404's round trip, which is the host's (172 ms on a loaded
// runner, #1257): the page sets the file's `src` no later than the card's first frame, the song fails in the error's own
// task, and no card frame follows the error. Every stamp is `performance.now()`.
test('a dead file the warm never finished: the card shows only for its 404 round trip', async ({ world }) => {
	// shortcut: no equivalent on the new TV, which warms no song in a hidden slot and shows the intro before loading
	// the file. A delete candidate at the switch (#2154).
	test.fixme(true, 'the new TV has no warmed slot: its intro always comes before the file is tried');
	const worker = await startFakeWorker(world);
	let open!: () => void;
	const gate = new Promise<void>((resolve) => (open = resolve));
	try {
		const r = await room(world, (tv, id) =>
			tv.route(`**/*${id}*`, async (route) => {
				await gate;
				await route.fulfill({ status: 404, body: '' }).catch(() => {});
			})
		);
		await r.tv.evaluate((id) => {
			const w = window as unknown as { srcAt: number[]; deadAt: number[]; failedOnError: boolean[] };
			w.srcAt = [];
			w.deadAt = [];
			w.failedOnError = [];
			let inError = false;
			// When the page points an element at Theo's file: the page's own act, before any host task runs the load.
			new MutationObserver((records) => {
				for (const rec of records)
					if ((rec.target as Element).getAttribute('src')?.includes(id)) w.srcAt.push(performance.now());
			}).observe(document, { subtree: true, attributes: true, attributeFilter: ['src'] });
			document.addEventListener(
				'error',
				(e) => {
					if (!(e.target as Element).getAttribute?.('src')?.includes(id)) return;
					w.deadAt.push(performance.now());
					inError = true;
					const ch = new MessageChannel();
					ch.port1.onmessage = () => (inError = false);
					ch.port2.postMessage(0);
				},
				true
			);
			const warn = console.warn;
			console.warn = (...a: unknown[]) => {
				if (String(a[0]).includes('would not play')) w.failedOnError.push(inError);
				warn(...a);
			};
		}, r.theoMedia);
		await sampleFrames(r.tv, { cardTheo: [SEL.stateNext, 'Theo'] });
		const theoId = (await theoEntry(world.baseURL))!.id;
		await transportTap(r.maya, 'skip');
		// Answered only once his turn has started: before that, a 404 lands on the hidden slot, the warmed case above.
		await expect.poll(() => current(world), { timeout: 10_000 }).toBe(theoId);
		// And only once the visible slot plays his file: the error fails his turn on the spot only while it is playing,
		// and on the next stall tick before that (#1323).
		const playing = r.tv.locator(`.slot.visible audio[src*="${r.theoMedia}"]`);
		await expect.poll(() => playing.evaluate((a: HTMLMediaElement) => !a.paused), { timeout: 10_000 }).toBe(true);
		open();
		const stamps = () =>
			r.tv.evaluate(() => {
				const w = window as unknown as { srcAt: number[]; deadAt: number[]; failedOnError: boolean[] };
				return { srcAt: w.srcAt, deadAt: w.deadAt, failedOnError: w.failedOnError };
			});
		await expect.poll(async () => (await stamps()).failedOnError.length, { timeout: 12_000 }).toBeGreaterThan(0);
		const { srcAt, deadAt, failedOnError } = await stamps();
		expect(failedOnError[0], 'Theo’s song failed at a later tick, not on his file’s error').toBe(true);
		const card = (await seen(r.tv)).cardTheo;
		if (card) {
			const dead = deadAt.find((t) => t >= card.perfFirst);
			expect(dead, 'Theo’s card painted, and his file never failed after it').toBeDefined();
			const src = srcAt.filter((t) => t <= dead!).at(-1);
			expect(src, 'Theo’s file failed with no src set behind it').toBeDefined();
			expect(
				src! <= card.perfFirst,
				`the page pointed Theo’s element at his file ${Math.round(src! - card.perfFirst)} ms after his card painted`
			).toBe(true);
			expect(card.perfLast <= dead!, '"Now singing · Theo" painted after his file had failed').toBe(true);
		}
		await expect(r.tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 20_000 });
		// His turn was current and "playing" for seconds, but the TV never got past 0; his queue holds it.
		await r.theo.locator(HELD).waitFor();
	} finally {
		open();
		await worker.stop();
	}
});

test('a song that refuses to start: one quiet retry at 4 s, moved on at 8 s, and no "Tap anywhere"', async ({
	world
}) => {
	// #974 ignores a rejection whose src the slot has LEFT. This one is for the src it holds, so it must still fail.
	const worker = await startFakeWorker(world);
	try {
		const r = await room(world, rejectPlayFor);
		const { t0, theoId } = await skipMaya(world, r);
		const ms = await expectMovedOn(world, r, theoId, t0);
		expect(ms, 'not before the watchdog: a slow start is not a failure').toBeGreaterThan(7_500);
		expect(ms).toBeLessThan(10_000);
		expect(await reloads(r.tv), 'one quiet reload at 4 s').toBe(1);
		await expect(r.tv.locator(TAP)).toBeHidden();
		await tryAgain(world, r, theoId);
		await expect.poll(() => current(world), { timeout: 10_000 }).toBe(theoId);
	} finally {
		await worker.stop();
	}
});

test('a song that stalls mid-file: the reload does not save it, and the room moves on', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const r = await room(world, (tv, id) => stallFor(tv, id, 1, true));
		const { t0, theoId } = await skipMaya(world, r);
		await expectMovedOn(world, r, theoId, t0);
		expect(await reloads(r.tv), 'one reload, which the dead connection does not answer').toBe(1);
		await tryAgain(world, r, theoId);
		await expect.poll(() => current(world), { timeout: 10_000 }).toBe(theoId);
	} finally {
		await worker.stop();
	}
});

test('a hiccup the retry fixes: Theo sings on from where it stuck, and nobody is skipped', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const r = await room(world, (tv, id) => stallFor(tv, id, 1, false));
		const { theoId } = await skipMaya(world, r);
		// His intro first, then 1 s of song, then the 4 s retry.
		await expect.poll(() => reloads(r.tv), { timeout: 20_000 }).toBe(1);
		const stuck = await r.tv.evaluate(() => (window as unknown as { stalledAt?: number }).stalledAt ?? -1);
		// Resumed, not restarted: the server's playhead goes on past the stuck spot on Theo's song.
		await expect
			.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec, { timeout: 8_000 })
			.toBeGreaterThan(stuck + 1);
		expect(await current(world)).toBe(theoId);
		await expect(r.tv.locator(NOTICE)).toBeHidden();
	} finally {
		await worker.stop();
	}
});

test('never while the TV waits for a tap: the song is not skipped and the room keeps its turn', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		await readyId(world, maya, 'caroline');
		await readyId(world, maya, 'believin');
		const tv = await world.openTv({ sound: 'as-is' });
		// The new TV asks for its tap (T-07) when its AudioContext stays suspended, so the context is gated too.
		await requireActivationForPlayback(tv, { gateAudioContext: true, suspendAudioContext: true });
		await tv.reload();
		expect(await autoplayIsBlocked(tv), 'the autoplay shim is not in force').toBe(true);
		// Two phones: Maya's song coming up takes her phone to `/turn`, away from search.
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		await expect(tv.locator(TAP)).toBeVisible({ timeout: 30_000 });
		const first = await current(world);
		await tv.waitForTimeout(12_000); // past the watchdog's 8 s, with the TV silent the whole time
		expect(await current(world)).toBe(first);
		await expect(tv.locator(NOTICE)).toBeHidden();
		expect((await serverQueue(world.baseURL)).some((e) => e.status === 'picking')).toBe(false);
	} finally {
		await worker.stop();
	}
});

test('a failure on the last song gives way to the lobby, with the turn still held', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		const id = await readyId(world, theo, 'believin');
		const tv = await world.openTv();
		await tv.route(`**/*${id}*`, (route) => route.fulfill({ status: 404, body: '' }));
		// Not `queueReady`: its acknowledgement is the strip naming the song, and this song fails and is held (so the strip
		// rightly goes) faster than it polls. The TV is the witness instead.
		await openBrowseFromHome(theo);
		await theo.locator(SEL.search).fill('believin');
		await theo.locator(SEL.addTurn).first().click();
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 20_000 });
		await expect(tv.locator(SEL.tvLobby)).toBeVisible({ timeout: 10_000 });
		await expect(tv.locator(NOTICE)).toBeHidden();
		expect(await current(world)).toBeNull();
		expect(await serverQueue(world.baseURL)).toMatchObject([{ status: 'picking' }]);
		// Nothing is being made and nothing can start, so Theo's dock says neither.
		await expect(theo.getByText(/Making karaoke|Ready when you are/)).toHaveCount(0);
		// His queue says what the TV did: "Didn't play", with no place number promising a turn that is not coming.
		await openQueue(theo);
		const row = theo.locator(SEL.queueRow, { hasText: /believin/i });
		await expect(row).toContainText('Didn’t play');
		await expect(row.locator('.seq .n')).toHaveCount(0);
		await expect(row.locator(SEL.queueRemove)).toBeVisible();
		// Both ways back, on his own row (PR 2).
		await expect(row.getByTestId('row-retry')).toBeVisible();
		await expect(row.getByTestId('row-pick-another')).toBeVisible();
		// And the TV agrees: it is waiting for a song, not about to play his.
		await expect(tv.locator(SEL.tvLobby)).toBeVisible();
		await expect(tv.locator(NOTICE)).toHaveCount(0);
		// Nothing sits over the lobby's join QR (main's UI-06 leg): the topmost element at its centre is part of the QR.
		const qr = tv.locator(`${SEL.tvLobby} svg.qr`);
		await expect(qr).toBeVisible();
		const onTop = await qr.evaluate((svg) => {
			const r = svg.getBoundingClientRect();
			const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
			return !!top && svg.contains(top);
		});
		expect(onTop, 'the join QR is the topmost element at its centre').toBe(true);
	} finally {
		await worker.stop();
	}
});

test('Try again on the last song, after it failed mid-song: the TV tries it again and holds it again', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		const id = await readyId(world, theo, 'believin');
		const tv = await world.openTv();
		await stallFor(tv, id, 1, true);
		await openBrowseFromHome(theo);
		await theo.locator(SEL.search).fill('believin');
		await theo.locator(SEL.addTurn).first().click();
		await theo.goto('/turn');
		// It really started.
		await expect(theo.locator(':is([data-turn-screen="up"], [data-turn-screen="singing"])')).toBeVisible({
			timeout: 15_000
		});
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 25_000 });
		await expect.poll(() => current(world), { timeout: 10_000 }).toBeNull();
		// It had started, so his phone was on `/turn`: G-25 holds it.
		await expect(theo.locator(G25)).toBeVisible();
		await expect(retryOn(theo)).toBeVisible();
		await expect(tv.locator(NOTICE)).toBeHidden({ timeout: 10_000 });
		// The TV cannot start it this time. (No "You're up" before the TV starts it is G-24's on `/turn`; the old flood
		// that held it here went with ENC-TURN-090.)
		await rejectPlayFor(tv, id);
		await retryOn(theo).click();
		await expect.poll(() => current(world), { timeout: 10_000 }).not.toBeNull();
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 15_000 });
		await expect.poll(async () => (await theoEntry(world.baseURL))?.status, { timeout: 15_000 }).toBe('picking');
	} finally {
		await worker.stop();
	}
});

test('a dead file behind "Tap anywhere": the tap is spent, so the room moves on within 8 s', async ({ world }) => {
	// UI review of #994, D2: the tap retried play(), the dead file refused it, and the latch waited for a second tap
	// for good — the TV sat on "Now singing · Theo" over frozen lyrics.
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		const id = await readyId(world, theo, 'believin');
		await readyId(world, theo, 'prayer');
		const tv = await world.openTv({ sound: 'as-is' });
		await tv.route(`**/*${id}*`, (route) => route.fulfill({ status: 404, body: '' }));
		// The new TV asks for its tap (T-07) when its AudioContext stays suspended, so the context is gated too.
		await requireActivationForPlayback(tv, { gateAudioContext: true, suspendAudioContext: true });
		await tv.reload();
		expect(await autoplayIsBlocked(tv), 'the autoplay shim is not in force').toBe(true);
		await queueReady(theo, 'believin');
		await queueReady(ana, 'prayer');
		await expect(tv.locator(TAP)).toBeVisible({ timeout: 30_000 });
		await tv.waitForTimeout(9_000); // past the watchdog's 8 s: the tap screen is the TV's problem, nothing skips
		await expect(tv.locator(NOTICE)).toHaveCount(0);
		await tv.locator(`${TAP} button`).click(); // a TRUSTED tap: the only kind the shim counts
		const tapped = Date.now();
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 8_000 });
		expect(Date.now() - tapped).toBeLessThan(8_000);
		// The room moved on to Ana's song (her phone has no strip to read it off any more).
		const anaId = await entryOf(world, 'Ana');
		await expect.poll(() => current(world), { timeout: 8_000 }).toBe(anaId);
	} finally {
		await worker.stop();
	}
});

test('three dead files in a row: every one moves the room on, so a reused slot never stays failed', async ({
	world
}) => {
	// Code review of #994: a player slot outlives its songs, so its watchdog must reset per ENTRY. Which of the two
	// slots a song lands on is the gapless controller's business, but three failures in a row across two slots put two
	// of them on the SAME slot whatever it decides; a latched watchdog would leave the room on that one for good.
	test.setTimeout(300_000); // four phones and four songs to make
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		const bo = await world.openPhone('Bo');
		await readyId(world, maya, 'caroline');
		const dead = [
			await readyId(world, maya, 'believin'),
			await readyId(world, maya, 'prayer'),
			await readyId(world, maya, 'bohemian')
		];
		const tv = await world.openTv();
		for (const id of dead) await tv.route(`**/*${id}*`, (r) => r.fulfill({ status: 404, body: '' }));
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		await queueReady(ana, 'prayer');
		await queueReady(bo, 'bohemian');
		await expect(tv.locator(STAGE_BAND)).toContainText('Maya', { timeout: 30_000 });
		// Every band text the DOM ever holds, not only painted frames: T-06 shows the newest band, so a newer one (last
		// call, or the next failure) can replace a failure's band before a loaded host paints it.
		await tv.evaluate((sel) => {
			const w = window as unknown as { bands: string[] };
			w.bands = [];
			const note = () => {
				const text = document.querySelector(sel)?.textContent ?? '';
				if (text && w.bands.at(-1) !== text) w.bands.push(text);
			};
			new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
		}, NOTICE);
		await transportTap(maya, 'skip');
		await expect.poll(() => current(world), { timeout: 60_000 }).toBeNull();
		const bands = () => tv.evaluate(() => (window as unknown as { bands: string[] }).bands.join('\n'));
		for (const who of ['Theo', 'Ana', 'Bo'])
			await expect.poll(bands, { message: `${who}'s band` }).toContain(couldnt(who));
		expect((await serverQueue(world.baseURL)).filter((e) => e.status === 'picking')).toHaveLength(3);
	} finally {
		await worker.stop();
	}
});

test('a play() left pending on a TV nobody touched shows "Tap anywhere" and skips nobody', async ({ world }) => {
	// Code review of #994: a TV browser may leave a play() its autoplay policy refused PENDING rather than rejecting it.
	// Read as a stall, that would fail every song in the queue. A tap then gives the watchdog the song again.
	// shortcut: no equivalent on the new TV, which reads a refused autoplay off its AudioContext (T-07), not off a
	// pending play(): with the context running, a play() that never answers is the song's own stall (#2154).
	test.fixme(true, 'the new TV asks for its tap from a suspended AudioContext, never from a pending play()');
	const worker = await startFakeWorker(world);
	try {
		const r = await room(world, (tv, id) =>
			tv.evaluate((id) => {
				const orig = HTMLMediaElement.prototype.play;
				HTMLMediaElement.prototype.play = function () {
					if ((this.getAttribute('src') ?? '').includes(id)) return new Promise<void>(() => {});
					return orig.call(this);
				};
			}, id)
		);
		const theoId = (await theoEntry(world.baseURL))!.id;
		await transportTap(r.maya, 'skip');
		await expect(r.tv.locator(TAP)).toBeVisible({ timeout: 8_000 });
		await r.tv.waitForTimeout(10_000); // past the watchdog's 8 s
		expect(await current(world)).toBe(theoId);
		await expect(r.tv.locator(NOTICE)).toHaveCount(0);
		await r.tv.mouse.click(960, 540); // a trusted tap: now an unanswered play() is the song's problem
		await expect(r.tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 20_000 });
	} finally {
		await worker.stop();
	}
});

test('a TV that drops off during the notice: the room waits, and the TV that comes back starts it with its card', async ({
	world
}) => {
	// The owner's rulings on the r3 UI review: the server's fallback starts a held song only where a TV can play it.
	// With none, the room stays paused and no phone is told "You're up"; a TV that returns starts it from 0, with its
	// card, so its playhead and every phone start together.
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world);
	try {
		const r = await room(world, (tv, id) =>
			tv.route(`**/*${id}*`, (route) => route.fulfill({ status: 404, body: '' }))
		);
		await transportTap(r.maya, 'skip');
		await expect(r.tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 20_000 });
		// The SAME screen goes and comes back (#990's seat is its `encore_tv` cookie): a different screen would be a copy
		// for the seat's grace, and a copy rightly starts nothing.
		await r.tv.context().close(); // the TV goes, mid-notice
		await r.ana.waitForTimeout(9_000); // well past the fallback's 6 s
		expect((await serverPlayback(world.baseURL)).state, 'a song nobody can hear was started').toMatchObject({
			isPlaying: false,
			positionSec: 0
		});
		const back = await world.openTv(); // the TV returns: the world's TVs share one screen cookie, so it is the seat
		// Her intro (T-03) when her phone sent start, else straight to her stage.
		await back.locator(`${CARD}, ${STAGE_BAND}`, { hasText: 'Ana' }).first().waitFor({ timeout: 15_000 });
		// From the server's position (0), not from wherever the phones would have run on to: in step.
		await expect
			.poll(() => serverPlayback(world.baseURL).then((p) => p.state.isPlaying), { timeout: 15_000 })
			.toBe(true);
		await expect.poll(async () => (await readMaster(back))?.paused, { timeout: 10_000 }).toBe(false);
		const tvAt = (await readMaster(back))!.currentTime;
		expect(tvAt, 'the returned TV starts where the server is').toBeLessThan(2.5);
	} finally {
		await worker.stop();
	}
});

/** A media file whose request is accepted and never answered: nothing loads, no error, play() stays pending. */
const hangFor = (tv: Page, id: string) => tv.route(`**/*${id}*`, () => new Promise<void>(() => {}));

test('R2-H1 a file that never loads, on a TV nobody touched: no "Tap anywhere", and the room moves on within 8 s', async ({
	world
}) => {
	// Code review r2 of #994: Chromium leaves play() pending with readyState 0 and no error when the bytes never come,
	// and the autoplay guard read that as a refused autoplay: "Tap anywhere" for good, with Theo current at 31 s.
	const worker = await startFakeWorker(world);
	try {
		const r = await room(world, hangFor);
		await sampleFrames(r.tv, { hint: [TAP, ''] });
		const { t0 } = await skipMaya(world, r);
		await expect(r.tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: CAP_MS + 8_000 });
		// From his song coming up on the stage, past his intro.
		expect(Date.now() - ((await seen(r.tv)).stageTheo?.at ?? t0)).toBeLessThan(CAP_MS);
		expect((await seen(r.tv)).hint, '"Tap anywhere" for a song that never loaded').toBeUndefined();
		// (The old TV's "no reload of a fetch still open" has no equivalent: the new TV reloads once at 4 s whatever
		// the stall.)
	} finally {
		await worker.stop();
	}
});

test('R2-H2 a slow cold start (6 s) on a TV nobody touched: no false "Tap anywhere", and the song plays', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	let open!: () => void;
	const gate = new Promise<void>((resolve) => (open = resolve));
	try {
		// Gated on the skip so the pre-warm cannot absorb the delay: the file arrives 6 s after Maya's skip.
		const r = await room(world, (tv, id) =>
			tv.route(`**/*${id}*`, async (route) => {
				await gate;
				await new Promise((resolve) => setTimeout(resolve, 6_000));
				await route.continue();
			})
		);
		await sampleFrames(r.tv, { hint: [TAP, ''] });
		// play() answers 300 ms late, as on a starved host, so a watchdog tick always lands between the file arriving and
		// play() settling: counting from the play() alone flashed "Tap anywhere" there (#1267).
		await r.tv.evaluate(() => {
			const orig = HTMLMediaElement.prototype.play;
			HTMLMediaElement.prototype.play = function () {
				const p = orig.call(this);
				return p.then(
					(v) => new Promise<void>((res) => setTimeout(() => res(v), 300)),
					(e) => new Promise<void>((_, rej) => setTimeout(() => rej(e), 300))
				);
			};
		});
		open();
		const { theoId } = await skipMaya(world, r);
		await expect
			.poll(() => serverPlayback(world.baseURL).then((p) => p.state.positionSec), { timeout: 15_000 })
			.toBeGreaterThan(1);
		expect(await current(world), 'Theo’s slow song was skipped instead of played').toBe(theoId);
		expect((await seen(r.tv)).hint, '"Tap anywhere" on a TV whose autoplay works').toBeUndefined();
		await expect(r.tv.locator(NOTICE)).toHaveCount(0);
	} finally {
		open();
		await worker.stop();
	}
});

// A slow cold start AND a refused autoplay, as on a first boot of a slow host (review of #1280): the 6 s file lands, the
// play() the policy holds never answers, and the TV must show the tap screen before the 8 s failure and keep the turn.
test('a slow cold start (6 s) and a refused autoplay: the tap screen, not a failure', async ({ world }) => {
	// shortcut: no equivalent on the new TV, which asks for its tap from a suspended AudioContext, not a pending
	// play() (#2154). "never while the TV waits for a tap" holds the T-07 half.
	test.fixme(true, 'the new TV asks for its tap from a suspended AudioContext, never from a pending play()');
	const worker = await startFakeWorker(world);
	let open!: () => void;
	const gate = new Promise<void>((resolve) => (open = resolve));
	try {
		const r = await room(world, async (tv, id) => {
			await tv.route(`**/*${id}*`, async (route) => {
				await gate;
				await new Promise((resolve) => setTimeout(resolve, 6_000));
				await route.continue();
			});
			await tv.evaluate((id) => {
				const orig = HTMLMediaElement.prototype.play;
				HTMLMediaElement.prototype.play = function () {
					if ((this.getAttribute('src') ?? '').includes(id)) return new Promise<void>(() => {});
					return orig.call(this);
				};
			}, id);
		});
		await sampleFrames(r.tv, { hint: [SEL.autoplayHint, ''] });
		open();
		const { theoId } = await skipMaya(world, r);
		await expect(r.tv.locator(TAP), 'no tap screen before the 8 s failure').toBeVisible({
			timeout: 12_000
		});
		await r.tv.waitForTimeout(6_000); // past the watchdog's 8 s from the skip
		expect(await current(world), 'Theo’s turn was failed instead of waiting for a tap').toBe(theoId);
		await expect(r.tv.locator(NOTICE)).toHaveCount(0);
	} finally {
		open();
		await worker.stop();
	}
});

/** Wait until the server plays `entryId` (current, and past its intro); returns that moment, which is when the TV's
 *  stage takes the song and its watchdog starts. */
async function becomesCurrent(world: World, entryId: string): Promise<number> {
	await expect
		.poll(
			async () => {
				const { state } = await serverPlayback(world.baseURL);
				return state.currentEntryId === entryId && state.isPlaying;
			},
			{ timeout: 30_000, intervals: [100] }
		)
		.toBe(true);
	return Date.now();
}
/** One singer's only entry, by display name, once the room's snapshot has it: on a loaded host the read can come
 *  before the add is in it (#1342). */
async function entryOf(world: World, name: string): Promise<string> {
	const find = async () => {
		const sync = await serverSync(world.baseURL);
		const id = sync.singers?.find((s) => s.displayName === name)?.id;
		return sync.entries.find((e) => e.singerId === id)?.id;
	};
	let found: string | undefined;
	await expect
		.poll(async () => (found = await find()), { message: `${name}'s entry never reached the queue`, timeout: 10_000 })
		.toBeDefined();
	return found!;
}

// UI review r2 of #994: a room update for the SAME entry re-ran the watchdog's reset, restarting the count with a fresh
// retry, so after a song ended by itself the "8 s" cap took 13-15 s and two reloads. These legs reach the next song by
// a natural end, with room traffic inside the window, and hold the cap to 8 s plus a margin for the tick and the RTT.
const CAP_MS = 8_000 + 1_500;

test('a natural end, then a song that will not start: moved on within 8 s, one reload, despite room updates', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		await readyId(world, maya, 'caroline');
		const theoMedia = await readyId(world, maya, 'believin');
		await readyId(world, maya, 'prayer');
		const tv = await world.openTv();
		await countReloads(tv);
		await rejectPlayFor(tv, theoMedia);
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		const theoAt = await becomesCurrent(world, await entryOf(world, 'Theo')); // Maya's 8 s song ran out by itself
		await tv.waitForTimeout(3_000);
		await queueReady(maya, 'prayer'); // a queue add lands mid-window: a room update for the same entry
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: CAP_MS });
		expect(Date.now() - theoAt, 'from his song coming up to the notice').toBeLessThan(CAP_MS);
		expect(await reloads(tv), 'one reload, despite the room update').toBe(1);
	} finally {
		await worker.stop();
	}
});

test('a natural end, then a file that never loads: moved on within 8 s, despite room updates', async ({ world }) => {
	// A dead file fails on its media error and never reaches the watchdog, so it cannot catch a watchdog that keeps
	// restarting its count. A file that never loads (no bytes, no error) is held by the watchdog alone.
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		await readyId(world, maya, 'caroline');
		const theoMedia = await readyId(world, maya, 'believin');
		await readyId(world, maya, 'prayer');
		const tv = await world.openTv();
		await hangFor(tv, theoMedia);
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		const theoAt = await becomesCurrent(world, await entryOf(world, 'Theo')); // Maya's 8 s song ran out by itself
		await tv.waitForTimeout(3_000);
		await queueReady(maya, 'prayer'); // a room update for the same entry, mid-window
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: CAP_MS });
		expect(Date.now() - theoAt, 'from his song coming up to the notice').toBeLessThan(CAP_MS);
		await expect(tv.locator(TAP)).toBeHidden();
	} finally {
		await worker.stop();
	}
});

test('a second failure after a song that played out: also within 8 s of its song coming up', async ({ world }) => {
	// Theo will not start; Ana is held, then plays her whole 8 s song; then Bo will not start. Bo is the case the
	// review timed at 12.6-12.9 s.
	test.setTimeout(300_000);
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		const bo = await world.openPhone('Bo');
		await readyId(world, maya, 'caroline');
		const theoMedia = await readyId(world, maya, 'believin');
		await readyId(world, maya, 'prayer');
		const boMedia = await readyId(world, maya, 'bohemian');
		const tv = await world.openTv();
		await countReloads(tv);
		await rejectPlayFor(tv, theoMedia);
		await rejectPlayFor(tv, boMedia);
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		await queueReady(ana, 'prayer');
		await queueReady(bo, 'bohemian');
		const boId = await entryOf(world, 'Bo');
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 30_000 });
		const boAt = await becomesCurrent(world, boId); // after Ana's held song played out
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Bo'), { timeout: CAP_MS });
		expect(Date.now() - boAt, 'from Bo’s song coming up to the notice').toBeLessThan(CAP_MS);
		expect(await reloads(tv), 'one reload each, never two for Bo').toBe(2);
	} finally {
		await worker.stop();
	}
});

type ProbeOp = { op: 'turn.retry'; id: string } | { op: 'line.swap'; id: string; mediaId: string; keyShift: number };
/** One queue op over a fresh socket opened IN `page`, so its cookies go with it: what the server answered. */
function opFrom(page: Page, wsPath: string, op: ProbeOp): Promise<string> {
	return page.evaluate(
		({ wsPath, op }) =>
			new Promise<string>((resolve) => {
				const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${wsPath}`);
				const clientOpId = `probe-${Math.random().toString(36).slice(2)}`;
				const t = setTimeout(() => resolve('timeout'), 4_000);
				ws.onopen = () => {
					ws.send(JSON.stringify({ t: 'hello' }));
					ws.send(JSON.stringify({ type: 'queue:command', command: { clientOpId, op } }));
				};
				ws.onmessage = (ev) => {
					const f = JSON.parse(String(ev.data));
					const done = (s: string) => (clearTimeout(t), ws.close(), resolve(s));
					for (const e of f.t === 'snapshot' || f.t === 'delta' ? (f.legacy ?? []) : f.t ? [] : [f]) {
						if (e.type === 'op:reject' && e.clientOpId === clientOpId) done(`reject: ${e.reason}`);
						if (e.type === 'queue:patch' && e.patch?.causedBy === clientOpId) done('applied');
					}
				};
			}),
		{ wsPath, op }
	);
}
/** The same from the test runner itself: no browser, no cookie. */
function opCookieless(baseURL: string, op: ProbeOp): Promise<string> {
	return new Promise((resolve) => {
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws`);
		const t = setTimeout(() => resolve('timeout'), 4_000);
		ws.onopen = () => {
			ws.send(HELLO);
			ws.send(JSON.stringify({ type: 'queue:command', command: { clientOpId: 'probe-anon', op } }));
		};
		ws.onmessage = (ev: MessageEvent) => {
			const done = (s: string) => (clearTimeout(t), ws.close(), resolve(s));
			for (const e of legacyEvents(ev.data)) {
				if (e.type === 'op:reject' && e.clientOpId === 'probe-anon') done(`reject: ${e.reason}`);
				if (e.type === 'queue:patch' && e.patch?.causedBy === 'probe-anon') done('applied');
			}
		};
	});
}

test('only Theo can lift his hold: Try again and Pick another from Ana, the TV or a cookieless socket are refused', async ({
	world
}) => {
	// The #1047 reviews measured Ana lifting Theo's hold twice: by Try again (r1), then by "picking" his own dead song
	// for him with Pick another (r2). Both asked for a capability every singer has. Folds in reviews/pr-1047-r2-sec.
	const worker = await startFakeWorker(world);
	try {
		const r = await room(world, (tv, id) =>
			tv.route(`**/*${id}*`, (route) => route.fulfill({ status: 404, body: '' }))
		);
		const { theoId } = await skipMaya(world, r);
		await expect(r.tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 20_000 });
		await expect.poll(async () => (await theoEntry(world.baseURL))?.status).toBe('picking');
		const retry: ProbeOp = { op: 'turn.retry', id: theoId };
		const sameSong: ProbeOp = { op: 'line.swap', id: theoId, mediaId: r.theoMedia, keyShift: 0 };
		const anaSong = (await serverQueue(world.baseURL)).find((e) => e.status === 'playing')!.mediaId;
		const otherSong: ProbeOp = { op: 'line.swap', id: theoId, mediaId: anaSong, keyShift: 0 };
		for (const op of [retry, sameSong, otherSong]) {
			expect(await opFrom(r.ana, '/ws', op), `Ana's ${op.op}`).toBe('reject: only the singer can change this entry');
			expect(await opFrom(r.tv, '/ws?role=tv', op), `the TV's ${op.op}`).toBe('reject: join the room first');
			expect(await opCookieless(world.baseURL, op), `a cookieless ${op.op}`).toBe('reject: join the room first');
		}
		// `retries` is optional on the wire until a retry or swap writes it: absent is none spent.
		const held = await theoEntry(world.baseURL);
		expect(held).toMatchObject({ mediaId: r.theoMedia, status: 'picking' });
		expect(held?.retries ?? 0).toBe(0);
		await expect(r.theo.locator(HELD)).toBeVisible();
		// Theo's own is the one that lands.
		expect(await opFrom(r.theo, '/ws', retry)).toBe('applied');
		await expect.poll(async () => (await theoEntry(world.baseURL))?.status).toBe('queued');
	} finally {
		await worker.stop();
	}
});

test('Try again goes ahead of whoever is On deck', async ({ world }) => {
	// Proposal 11: the turn plays straight after the current song. (Proposal 14's "Theo goes first" notice to the one who
	// loses On deck went with the old tabs' flood, ENC-TURN-090; the new screens have no such line.)
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		const bo = await world.openPhone('Bo');
		await readyId(world, maya, 'caroline');
		const theoMedia = await readyId(world, maya, 'believin');
		await readyId(world, maya, 'prayer');
		await readyId(world, maya, 'bohemian');
		const tv = await world.openTv();
		await tv.route(`**/*${theoMedia}*`, (route) => route.fulfill({ status: 404, body: '' }));
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		await queueReady(ana, 'prayer');
		await queueReady(bo, 'bohemian');
		await expect(tv.locator(STAGE_BAND)).toContainText('Maya', { timeout: 30_000 });
		await transportTap(maya, 'skip');
		await expect(tv.locator(NOTICE)).toContainText(couldnt('Theo'), { timeout: 20_000 });
		// Ana sings next and Bo is On deck: the server's up-next says so.
		const boId = await entryOf(world, 'Bo');
		await expect.poll(() => serverUpNext(world.baseURL)).toBe(boId);
		await theo.goto('/turn');
		await retryOn(theo).click();
		const theoId = (await theoEntry(world.baseURL))!.id;
		await expect.poll(() => serverUpNext(world.baseURL)).toBe(theoId);
	} finally {
		await worker.stop();
	}
});
