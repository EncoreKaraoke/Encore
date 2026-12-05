// One new TV at 960 × 540 on a fixture room (D-32, #2587), for the T- screen specs: no phones, so a run is one page.
// `load()` sends a moment and state through the fixture door and waits until this TV's socket has it.
import type { Browser, BrowserContext, Page } from '@playwright/test';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { expect } from './fixtures';
import { setTvScale, TV_DPR, TV_VIEWPORT } from './tv';
import { serveAudio, tone } from './audio';

/** The fixture's stage song (FIXTURE_STAGE_AUDIO), which nothing serves: a tone for every TV, so a screen that mounts
 *  T-04 (Paused) logs no 404. On the context, so a spec's own `page.route` for it wins. */
const STAGE_WAV = tone();

/**
 * A TV whose sound has had its press. In the pinned image the page's AudioContext resumes on load only when a
 * Playwright CDP call happened to grant the frame activation first (docs/E2E.md#autoplay), so now and then it stays
 * `suspended` and the new TV rightly shows T-07 a second on (#2117), failing a spec of another screen. Those install
 * this so the context reads `running`; T-07's real-path test uses world/autoplay.ts's policy instead.
 */
export function soundOn() {
	const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!.get!;
	Object.defineProperty(BaseAudioContext.prototype, 'state', {
		configurable: true,
		get(this: BaseAudioContext) {
			return real.call(this) === 'closed' ? 'closed' : 'running';
		}
	});
}

export interface TvRoom {
	page: Page;
	ctx: BrowserContext;
	/** The scene root, `[data-ui="enc-tv"]`. */
	root: ReturnType<Page['locator']>;
	/** `POST /api/dev/fixture`; resolves once this TV's socket has heard that snapshot, and when it did (ms). */
	load(at: Moment, state?: string, overrides?: Record<string, string>): Promise<number>;
	close(): Promise<void>;
}

export async function openTvRoom(
	browser: Browser,
	baseURL: string,
	o: {
		at: Moment;
		state?: string;
		/** Fixture overrides (D-32), e.g. `{ role: 'board' }` for T-13. */
		overrides?: Record<string, string>;
		scale?: number;
		init?: () => void;
		/** `soundOn` first unless `as-is` (the context as the harness leaves it). */
		sound?: 'on' | 'as-is';
		/** The `tv` project's fit runs are reduced; the motion checks and traces are not. */
		motion?: 'reduce' | 'no-preference';
	}
): Promise<TvRoom> {
	const ctx = await browser.newContext({
		baseURL,
		viewport: TV_VIEWPORT,
		deviceScaleFactor: TV_DPR,
		reducedMotion: o.motion ?? 'reduce'
	});
	await ctx.route('**/media/fixture/stage.wav', (r) => serveAudio(r, STAGE_WAV));
	const page = await ctx.newPage();
	if (o.sound !== 'as-is') await page.addInitScript(soundOn);
	if (o.init) await page.addInitScript(o.init);
	const heard: { epoch: string; rev: number; at: number }[] = [];
	page.on('websocket', (ws) =>
		ws.on('framereceived', ({ payload }) => {
			if (typeof payload !== 'string' || !payload.startsWith('{"t":"snapshot"')) return;
			const f = JSON.parse(payload) as { epoch: string; rev: number };
			heard.push({ epoch: f.epoch, rev: f.rev, at: Date.now() });
		})
	);
	const root = page.locator('[data-ui="enc-tv"]');
	const load: TvRoom['load'] = async (at, state, overrides) => {
		const res = await fetch(`${baseURL}/api/dev/fixture`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: baseURL },
			body: JSON.stringify({ at, state, overrides })
		});
		expect(res.status, `POST /api/dev/fixture ${at} ${state ?? ''}: build with ENCORE_FIXTURES=1`).toBe(200);
		const { rev, data } = (await res.json()) as { rev: number; data: { epoch: string } };
		await expect
			.poll(() => heard.find((h) => h.epoch === data.epoch && h.rev === rev)?.at, { message: `the TV got ${at}` })
			.toBeDefined();
		return heard.find((h) => h.epoch === data.epoch && h.rev === rev)!.at;
	};
	const extra = new URLSearchParams(o.overrides ?? {}).toString();
	const q = `at=${o.at}${o.state ? `&state=${encodeURIComponent(o.state)}` : ''}${extra ? `&${extra}` : ''}`;
	await page.goto(`/tv?ui=next&${q}`);
	await expect(root).toHaveAttribute('data-connection', 'online');
	await setTvScale(page, o.scale ?? 1);
	// The socket's own hello is answered with the real room: once it has been, load the fixture again so it holds that.
	await expect.poll(() => heard.length, { message: 'the TV socket got its first snapshot' }).toBeGreaterThan(0);
	await load(o.at, o.state, o.overrides);
	return { page, ctx, root, load, close: () => ctx.close() };
}
