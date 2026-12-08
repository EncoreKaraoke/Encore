// #989 (#2154): a stage that becomes the room's TV, or stops being it, stays the same stage. Each snapshot's screen
// says whether this TV holds the seat (`copy`, #3159), and the stage turns quiet or live in place, so its lyrics never
// go and come back. The socket is held here: its first snapshot is marked a copy, then the real one is let through.
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';
import { needsTvBranch } from '../../world/tv-branches';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = 'main.scene[data-screen="T-04"]';
const PART = '[data-screen-part="T-04"]';

type Probe = { removed: number };

test('T-04: a copy made the room`s TV, and the reverse, keeps its stage and lyrics mounted (#989)', async ({
	browser,
	world
}) => {
	// Whether the page's player plays is read off stageAudio's graph; its `<audio>` element is not in the DOM.
	needsTvBranch('encStageAudio');
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	await ctx.addInitScript(soundOn);
	// Every T-04 part the page ever drops, counted from before the page's first script.
	await ctx.addInitScript((part) => {
		const probe = { removed: 0 };
		(globalThis as unknown as { encSeatProbe: typeof probe }).encSeatProbe = probe;
		new MutationObserver((records) => {
			for (const r of records)
				for (const n of r.removedNodes)
					if (n instanceof Element && (n.matches(part) || n.querySelector(part))) probe.removed++;
		}).observe(document, { childList: true, subtree: true });
	}, PART);
	const page = await ctx.newPage();
	await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));

	let release = () => {};
	let quieted = () => {};
	const quiet = new Promise<void>((go) => (quieted = go));
	await page.routeWebSocket(/\/ws\?role=tv/, (ws) => {
		const server = ws.connectToServer();
		ws.onMessage((m) => server.send(m));
		let held: string | null = null;
		server.onMessage((m) => {
			const f = JSON.parse(String(m)) as { t?: string; room?: { screen?: { copy?: true } } };
			if (held === null && f.t === 'snapshot' && f.room?.screen) {
				held = String(m);
				f.room.screen.copy = true;
				ws.send(JSON.stringify(f));
				release = () => ws.send(held!);
				return quieted();
			}
			ws.send(m);
		});
	});

	try {
		await page.goto(`/tv?ui=next&at=theo`);
		await expect(page.locator(STAGE)).toBeVisible();
		await quiet;
		// A copy: the stage is still up with its lyrics, and the page's player plays nothing.
		await expect(page.locator(`${PART} .ly`).first()).toBeVisible();
		const removed = () => page.evaluate(() => (globalThis as unknown as { encSeatProbe: Probe }).encSeatProbe.removed);
		const paused = () =>
			page.evaluate(
				() => (globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio?.el.paused ?? true
			);
		await expect.poll(paused).toBe(true);

		// The seat: the same stage takes the player and the song plays on, its lyrics never gone.
		release();
		await resumeStageAudio(page);
		await expect.poll(paused, { timeout: 10_000 }).toBe(false);
		await expect(page.locator(`${PART} .ly`).first()).toBeVisible();
		expect(await removed(), 'the T-04 stage was mounted again').toBe(0);
	} finally {
		await ctx.close();
	}
});
