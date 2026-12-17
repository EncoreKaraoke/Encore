// One new TV at 960 × 540 on a fixture room (D-32, #2587), for the T- screen specs: no phones, so a run is one page.
// `load()` sends a moment and state through the fixture door and waits until this TV's socket has it.
import type { Browser, BrowserContext, Page } from '@playwright/test';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { expect } from './fixtures';
import { setTvScale, TV_DPR, TV_VIEWPORT } from './tv';
import { serveAudio, tone } from './audio';
import { soundOn } from './sound-on';
import { needsTvBranch } from './tv-branches';

/** The fixture's stage song (FIXTURE_STAGE_AUDIO), which nothing serves: a tone for every TV, so a screen that mounts
 *  T-04 (Paused) logs no 404. On the context, so a spec's own `page.route` for it wins. */
const STAGE_WAV = tone();

export { soundOn };

/** An init script: the page's AudioContext stays suspended, and its resume does nothing, while `window.__blocked` is
 *  true (T-07's sound blocked). */
export function mockBlocked() {
	const w = window as unknown as { __blocked: boolean; AudioContext: typeof AudioContext };
	w.__blocked = true;
	const Real = w.AudioContext;
	w.AudioContext = class extends Real {
		get state(): AudioContextState {
			return w.__blocked ? 'suspended' : super.state;
		}
		resume(): Promise<void> {
			return w.__blocked ? Promise.resolve() : super.resume();
		}
	};
}

export interface TvRoom {
	page: Page;
	ctx: BrowserContext;
	/** The scene root, `main.scene`. */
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
		/** An init script (a function, or a script's source). */
		init?: (() => void) | string;
		/** The TV's size in CSS px, for a spec at more sizes than the TV's own (#5737). */
		viewport?: { width: number; height: number };
		/** `soundOn` first unless `as-is` (the context as the harness leaves it). */
		sound?: 'on' | 'as-is';
		/** The `tv` project's fit runs are reduced; the motion checks and traces are not. */
		motion?: 'reduce' | 'no-preference';
		/** The /tv document served with COOP and COEP, so the page is `crossOriginIsolated` and can measure its own
		 *  memory (`performance.measureUserAgentSpecificMemory`, ENC-TVP-009). */
		isolated?: boolean;
		/** The stage's song, for a test that runs past the default tone's 8 s (the song clock wraps at its end). */
		wav?: Buffer;
		/** A directory: the context records its video there (a motion PR's evidence). */
		video?: string;
	}
): Promise<TvRoom> {
	if (o.state?.split(',').includes('T-07')) needsTvBranch('?state=T-07');
	if (o.overrides?.drift) needsTvBranch('?drift=');
	const ctx = await browser.newContext({
		baseURL,
		viewport: o.viewport ?? TV_VIEWPORT,
		deviceScaleFactor: TV_DPR,
		reducedMotion: o.motion ?? 'reduce',
		...(o.video && { recordVideo: { dir: o.video, size: o.viewport ?? TV_VIEWPORT } })
	});
	await ctx.route('**/media/fixture/stage.wav', (r) => serveAudio(r, o.wav ?? STAGE_WAV));
	if (o.isolated)
		await ctx.route(
			(u) => u.pathname === '/tv',
			async (r) => {
				const res = await r.fetch();
				const headers = {
					...res.headers(),
					'cross-origin-opener-policy': 'same-origin',
					'cross-origin-embedder-policy': 'require-corp'
				};
				await r.fulfill({ response: res, headers });
			}
		);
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
	const root = page.locator('main.scene');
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
