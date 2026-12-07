// CLAIM 7 the join's position, on the new TV (ENC-QA-034). The old claim measured the phone join on its two hosts and
// went with the old join (#2878); on the new TV the join is its QR plate (C14, `TvQr`), or the room code in its place
// (D-44 `joinShow`), and HANDOFF §7 asks that the corner QR sit inside the safe area. CLAIM 15 reads text boxes only,
// so a plate's squares could leave the frame unseen: this reads every join box, at the set's 960 x 540, inside 04
// TV-05's 48/27 px. T-01 (an empty room: the attract QR), T-02 (a started party: the corner and the mid plate) and the
// stage during a song (whatever join it keeps). T-01 and T-02 must show one, so a join that stops rendering fails.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { joinData } from '../../world/join';
import { soundOn } from '../../world/tv-room';
import { TV_SAFE, TV_VIEWPORT } from '../../world/tv';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

/** Each visible join box (`TvQr`'s plate and its code-only line both carry `data-size="tv-…"`) and where it sits. */
const JOIN = '[data-tv-root] [data-size^="tv-"]';

test('CLAIM 7 the new TV keeps its join QR inside 48/27 px at 960x540, empty room, lobby and during a song', async ({
	world,
	browser
}) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const tv = await ctx.newPage();
		await tv.addInitScript(soundOn);
		const read = () =>
			tv.evaluate(
				({ join, safe }) => {
					const W = innerWidth;
					const H = innerHeight;
					const boxes = [...document.querySelectorAll<HTMLElement>(join)].filter((el) => el.checkVisibility());
					const out = boxes
						.map((el) => ({ el, r: el.getBoundingClientRect() }))
						.filter(
							({ r }) =>
								r.left < safe.x - 0.5 ||
								r.top < safe.y - 0.5 ||
								r.right > W - safe.x + 0.5 ||
								r.bottom > H - safe.y + 0.5
						)
						.map(({ el, r }) => `${el.dataset.size} at ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
					return { shown: boxes.length, out };
				},
				{ join: JOIN, safe: TV_SAFE }
			);

		// T-01: an unstarted party's attract screen.
		await tv.goto('/tv?ui=next');
		await expect(tv.locator('[data-tv-code]')).toHaveAttribute('data-tv-code', world.code);
		await expect(tv.locator(JOIN).first()).toBeVisible({ timeout: 15_000 });
		const attract = await read();
		expect(attract.out, 'CLAIM 7 the new TV at 960x540, empty room').toEqual([]);

		// A canary plate in the band proves the reader catches one.
		await tv.evaluate(() => {
			const s = Object.assign(document.createElement('div'), { textContent: 'canary' });
			s.dataset.size = 'tv-canary';
			s.style.cssText = 'position:fixed;right:4px;bottom:4px';
			document.querySelector('[data-tv-root]')!.appendChild(s);
		});
		expect((await read()).out.join('\n'), 'CLAIM 7 the reader missed a plate in the band').toContain('tv-canary');
		await tv.evaluate(() => document.querySelector('[data-size="tv-canary"]')?.remove());

		// T-02: a started party's lobby (as CLAIM 6 starts one: the joined host starts it).
		const joined = await tv.request.post('/api/join', { data: joinData(world.code, 'GateJoin') });
		expect(joined.ok(), `could not join: ${joined.status()}`).toBe(true);
		await world.becomeHost(tv);
		const start = await tv.request.post('/api/room/start');
		expect([200, 409], `could not start the party: ${start.status()}`).toContain(start.status());
		await tv.reload();
		await expect(tv.locator(SEL.tvLobby)).toBeVisible({ timeout: 15_000 });
		await expect(tv.locator(JOIN).first()).toBeVisible({ timeout: 15_000 });
		await tv.waitForTimeout(500);
		expect.soft((await read()).out, 'CLAIM 7 the new TV at 960x540, the lobby').toEqual([]);

		// During a song: the stage (T-04), and any join it keeps on screen.
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		await expect(tv.locator(SEL.tvStage)).toBeVisible({ timeout: 30_000 });
		await tv.waitForTimeout(500);
		expect.soft((await read()).out, 'CLAIM 7 the new TV at 960x540, during a song').toEqual([]);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});
