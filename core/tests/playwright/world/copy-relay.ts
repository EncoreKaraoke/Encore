// A live room with the room's new TV playing a real song and a second screen the host set to a copy role (T-13's
// board, T-14's words), for the copy clock on the real relay (D-21): the seated TV's `tv:telemetry` comes back to the
// copy as `tv:clock`. The copy's socket counts every `tv:clock` it hears in `window.__clocks`, and shifts each by
// `window.__shift` seconds. A fixture turn is never the room's current entry, so this needs the fake worker.
import type { Browser, Page } from '@playwright/test';
import { expect, type World } from './fixtures';
import { startFakeWorker } from './workers';
import { queueReady, readySong } from './actors';
import { resumeStageAudio } from './audio';
import { soundOn } from './sound-on';
import { TV_VIEWPORT } from './tv';

/** The demo song the room plays: long enough for every check. */
export const RELAY_SONG = { file: 'long-take.wav', seconds: 60, hz: [196, 246.94] };

const ROOT = 'main.scene';

function shiftClock() {
	const w = window as unknown as { __shift: number; __clocks: number };
	w.__shift = 0;
	w.__clocks = 0;
	const Real = window.WebSocket;
	window.WebSocket = class extends Real {
		constructor(url: string | URL, p?: string | string[]) {
			super(url, p);
			this.addEventListener(
				'message',
				(e) => {
					if (typeof e.data !== 'string' || !e.data.includes('"tv:clock"') || e.isTrusted === false) return;
					w.__clocks++;
					if (!w.__shift) return;
					const f = JSON.parse(e.data);
					f.positionSec += w.__shift;
					e.stopImmediatePropagation();
					this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(f) }));
				},
				{ capture: true }
			);
		}
	};
}

export interface CopyRelay {
	/** The copy screen's page. */
	page: Page;
	/** Shifts each `tv:clock` the copy hears from now on by `sec`. */
	shift(sec: number): Promise<void>;
	close(): Promise<void>;
}

/** The room playing `RELAY_SONG` on its seated new TV, and a copy showing `shows`, already hearing the TV's clock.
 *  `init` runs on the copy's page before its scripts. */
export async function copyOnRelay(
	browser: Browser,
	world: World,
	shows: 'board' | 'words',
	init?: () => void
): Promise<CopyRelay> {
	const worker = await startFakeWorker(world, { seconds: RELAY_SONG.seconds });
	const main = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	const copy = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	const close = async () => {
		await main.close();
		await copy.close();
		await worker.stop();
	};
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'long');
		// The room's TV (the world's cookie holds the seat), then a second screen the host gives the copy role.
		await main.addCookies([world.tvCookie]);
		// As openTvRoom does: and on a build without `encStageAudio`, `resumeStageAudio` resumes the context it saw made.
		await main.addInitScript(soundOn);
		const tv = await main.newPage();
		await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
		// Headless Chromium may build the context suspended: T-07 comes up after its 1 s check, and OK runs it.
		await expect(tv.locator(ROOT)).toBeVisible();
		await tv.waitForTimeout(1_300);
		if ((await tv.locator(ROOT).getAttribute('data-screen')) === 'T-07') {
			await tv.keyboard.press('Enter');
			await expect(tv.locator(ROOT)).not.toHaveAttribute('data-screen', 'T-07');
		}
		await copy.addInitScript(shiftClock);
		if (init) await copy.addInitScript(init);
		const page = await copy.newPage();
		await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
		const listed = async () =>
			((await (await ana.request.get('/api/room/screens')).json()) as { data?: { id: string; main: boolean }[] })
				.data ?? [];
		await expect.poll(async () => (await listed()).length, { timeout: 10_000 }).toBe(2);
		const other = (await listed()).find((s) => !s.main)!;
		expect((await ana.request.patch(`/api/room/screens/${other.id}`, { data: { shows } })).status()).toBe(200);
		await expect(page.locator(ROOT)).toHaveAttribute('data-screen', shows === 'board' ? 'T-13' : 'T-14');

		await queueReady(ana, 'long');
		await expect(tv.locator(`${ROOT}[data-screen="T-04"]`)).toBeVisible({ timeout: 20_000 });
		await resumeStageAudio(tv);
		const clocks = () => page.evaluate(() => (window as unknown as { __clocks: number }).__clocks);
		await expect.poll(clocks, { timeout: 15_000 }).toBeGreaterThan(2);
		return {
			page,
			shift: (sec) => page.evaluate((v) => void ((window as unknown as { __shift: number }).__shift = v), sec),
			close
		};
	} catch (e) {
		await close();
		throw e;
	}
}
