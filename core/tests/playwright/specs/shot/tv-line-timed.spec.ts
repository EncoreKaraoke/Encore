// T-04 AT-21's motion rows (#5528): a line-timed line (no word times) sweeping across its row break, filmed in real
// time on the fixture build with the wipe's position sampled every rendered frame. The engine drives the wipe from
// the song clock, so a seek run can't film it (motion.ts); this writes the files `ui:review:publish-media --realtime`
// takes: realtime.gif, filmstrip-realtime.png (the frames and the trace) and metrics.json (the trace in numbers).
import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { serveAudio, tone } from '../../world/audio';
import { encodeRealtimeGif, type RawFrame } from '../../world/motion-realtime';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });
const OUT = resolve(process.env.MOTION_OUT ?? 'tests/playwright/.artifacts/motion');
const CUR = 'main.scene[data-screen="T-04"] .ly[data-role="cur"]:not(.instrumental)';
const WINDOW_MS = 6500;
// The fixture's lines run 16 s; the time is shared by letter (a CJK character is one), so each row should take its
// share at the same pace.
const LINE_S = 16;

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const ROWS = [
	{
		name: 'tv-line-timed',
		state: 'T-04/line-timed',
		units: [17, 16],
		what: 'Latin line-timed line (unchanged): the sweep runs on along row 1 and carries into row 2 with no pause'
	},
	{
		name: 'tv-line-timed-cjk',
		state: 'T-04/line-timed-cjk',
		units: [10, 9],
		what: 'CJK line-timed line: one unit per character, a steady sweep along row 1 that carries into row 2 on time'
	}
] as const;

type Sample = { t: number; px: number[]; w: number[] };

for (const row of ROWS)
	test(`motion: ${row.name}`, async ({ browser, world }) => {
		test.setTimeout(60_000);
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 1 });
		await ctx.addInitScript(soundOn);
		const page = await ctx.newPage();
		await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
		await page.goto(`/tv?ui=next&at=theo&state=${row.state}`);
		await page.waitForFunction(
			(sel) => {
				const ly = document.querySelector(sel);
				if (!ly || ly.querySelectorAll('.row').length !== 2 || document.fonts.status !== 'loaded') return false;
				return document
					.getAnimations()
					.some((a) => ((a.effect as KeyframeEffect).target as Element).matches('.ly-wipe'));
			},
			CUR,
			{ polling: 'raf' }
		);
		const box = (await page.locator(CUR).boundingBox())!;
		const pad = 24;
		const clip = {
			x: Math.max(0, Math.floor(box.x - pad)),
			y: Math.max(0, Math.floor(box.y - pad)),
			width: Math.min(TV_VIEWPORT.width, Math.ceil(box.width + 2 * pad)),
			height: Math.ceil(box.height + 2 * pad)
		};
		clip.width = Math.min(clip.width, TV_VIEWPORT.width - clip.x);

		const cdp = await ctx.newCDPSession(page);
		const shots: { at: number; data: string }[] = [];
		cdp.on('Page.screencastFrame', (f) => {
			shots.push({ at: (f.metadata.timestamp ?? Date.now() / 1000) * 1000, data: f.data });
			void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
		});
		await cdp.send('Page.startScreencast', {
			format: 'png',
			maxWidth: TV_VIEWPORT.width,
			maxHeight: TV_VIEWPORT.height
		});
		// Each rendered frame: each row's sung width (the wipe clip's right edge past the row's left) and the row width.
		const epoch0 = await page.evaluate((sel) => {
			const w = window as unknown as { __lt: { t: number; px: number[]; w: number[] }[]; __ltOn: boolean };
			w.__lt = [];
			w.__ltOn = true;
			const t0 = performance.now();
			const tick = () => {
				if (!w.__ltOn) return;
				const rows = [...document.querySelectorAll(`${sel} .row`)];
				const px: number[] = [];
				const wd: number[] = [];
				for (const r of rows) {
					const rb = r.getBoundingClientRect();
					const wb = r.querySelector('.ly-wipe')!.getBoundingClientRect();
					px.push(Math.min(rb.width, Math.max(0, wb.right - rb.left)));
					wd.push(rb.width);
				}
				w.__lt.push({ t: performance.now() - t0, px, w: wd });
				requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
			return performance.timeOrigin + t0;
		}, CUR);
		await page.waitForTimeout(WINDOW_MS);
		await cdp.send('Page.stopScreencast');
		const samples = await page.evaluate(() => {
			const w = window as unknown as { __lt: Sample[]; __ltOn: boolean };
			w.__ltOn = false;
			return w.__lt;
		});
		await cdp.detach().catch(() => {});

		// The trace: every 100 ms, each row's sung width in px and as a share of the row.
		const trace: { ms: number; px: number[]; pct: number[] }[] = [];
		for (let ms = 0; ms <= WINDOW_MS; ms += 100) {
			const s = samples.find((x) => x.t >= ms);
			if (!s || s.px.length !== 2) continue;
			trace.push({
				ms: Math.round(s.t),
				px: s.px.map((p) => Math.round(p)),
				pct: s.px.map((p, i) => Math.round((p / s.w[i]) * 1000) / 10)
			});
		}
		const two = samples.filter((s) => s.px.length === 2);
		const back = two.slice(1).filter((s, i) => s.px.some((p, r) => p < two[i].px[r] - 0.5)).length;
		const end0 = two.find((s) => s.px[0] >= s.w[0] - 0.5)?.t ?? null;
		const start1 = two.find((s) => s.px[1] > 0.5)?.t ?? null;
		// The longest run of frames where neither row moved while the line was still being sung.
		let still = 0;
		let from = 0;
		for (let i = 1; i < two.length; i++) {
			const moved = two[i].px.some((p, r) => p > two[i - 1].px[r] + 0.01);
			const done = two[i].px[1] >= two[i].w[1] - 0.5;
			if (moved || done) from = two[i].t;
			else still = Math.max(still, two[i].t - from);
		}
		// Pace in units per second on each row: the share of the row it crossed, times the row's units, per second.
		const pace = [0, 1].map((r) => {
			const moving = two.filter((s) => s.px[r] > 0.5 && s.px[r] < s.w[r] - 0.5);
			if (moving.length < 2) return null;
			const [a, b] = [moving[0], moving[moving.length - 1]];
			const share = b.px[r] / b.w[r] - a.px[r] / a.w[r];
			return Math.round(((share * row.units[r]) / ((b.t - a.t) / 1000)) * 100) / 100;
		});
		const expected = Math.round(((row.units[0] + row.units[1]) / LINE_S) * 100) / 100;
		const summary = {
			backwardFrames: back,
			row1FullAtMs: end0 === null ? null : Math.round(end0),
			row2StartsAtMs: start1 === null ? null : Math.round(start1),
			handoverGapMs: end0 === null || start1 === null ? null : Math.round(start1 - end0),
			longestStillMs: Math.round(still),
			unitsPerSecond: { row1: pace[0], row2: pace[1], expected }
		};

		const frames: RawFrame[] = [];
		let last = -Infinity;
		for (const f of shots) {
			const ms = Math.round(f.at - epoch0);
			if (ms < 0 || ms - last < 66) continue;
			last = ms;
			const src = PNG.sync.read(Buffer.from(f.data, 'base64'));
			const dst = new PNG({ width: clip.width, height: clip.height });
			PNG.bitblt(src, dst, clip.x, clip.y, clip.width, clip.height, 0, 0);
			frames.push({ ms, width: clip.width, height: clip.height, data: dst.data });
		}
		const dir = join(OUT, row.name);
		mkdirSync(dir, { recursive: true });
		const gif = encodeRealtimeGif(frames, 'realtime.gif');
		writeFileSync(join(dir, 'realtime.gif'), gif.gif);
		writeFileSync(join(dir, 'filmstrip-realtime.png'), await strip(page, row, frames, trace, summary));
		const metrics = {
			name: row.name,
			what: row.what,
			url: `/tv?at=theo&state=${row.state}`,
			build: 'ENCORE_FIXTURES=1',
			viewport: TV_VIEWPORT,
			windowMs: WINDOW_MS,
			sampledFrames: samples.length,
			gif: { frames: gif.frames, merged: gif.merged, halved: gif.halved },
			summary,
			trace
		};
		writeFileSync(join(dir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
		await ctx.close();
		console.log(`${row.name}: ${JSON.stringify(summary)}`);
		expect(back, 'the sweep never goes back').toBe(0);
		expect(summary.handoverGapMs, 'row 2 picks up as row 1 fills').not.toBeNull();
	});

/** The contact sheet: the trace as a chart (each row's sung share over time), then 8 frames across the window. */
async function strip(
	page: Page,
	row: (typeof ROWS)[number],
	frames: RawFrame[],
	trace: { ms: number; pct: number[] }[],
	summary: object
): Promise<Buffer> {
	const pick = Array.from({ length: 8 }, (_, i) => frames[Math.round((i * (frames.length - 1)) / 7)]);
	const url = (f: RawFrame) => {
		const p = new PNG({ width: f.width, height: f.height });
		f.data.copy(p.data);
		return `data:image/png;base64,${PNG.sync.write(p).toString('base64')}`;
	};
	const W = 900;
	const H = 180;
	const x = (ms: number) => 40 + (ms / WINDOW_MS) * (W - 60);
	const y = (pct: number) => 10 + (1 - pct / 100) * (H - 40);
	const line = (r: number, c: string) =>
		`<polyline fill="none" stroke="${c}" stroke-width="2" points="${trace.map((s) => `${x(s.ms)},${y(s.pct[r])}`).join(' ')}"/>`;
	const ticks = Array.from(
		{ length: WINDOW_MS / 1000 + 1 },
		(_, i) => `<text x="${x(i * 1000)}" y="${H - 8}">${i} s</text>`
	);
	const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:12px;background:#111;color:#ddd;font:13px sans-serif;width:${W}px">
<div><b>${row.name}</b>: ${row.what}</div><div style="color:#9a9">${JSON.stringify(summary)}</div>
<svg width="${W}" height="${H}" style="font:11px sans-serif;fill:#aaa"><line x1="40" x2="${W - 20}" y1="${y(0)}" y2="${y(0)}" stroke="#444"/>
<line x1="40" x2="${W - 20}" y1="${y(100)}" y2="${y(100)}" stroke="#444"/><text x="0" y="${y(100) + 4}">100%</text><text x="0" y="${y(0) + 4}">0%</text>
${ticks.join('')}${line(0, '#ff5fa2')}${line(1, '#5fd0ff')}
<text x="50" y="24" style="fill:#ff5fa2">row 1 sung</text><text x="140" y="24" style="fill:#5fd0ff">row 2 sung</text></svg>
${pick.map((f) => `<div style="margin-top:6px"><div>+${f.ms} ms</div><img src="${url(f)}" style="width:${W}px;display:block"></div>`).join('')}</body>`;
	const sheet = await page.context().newPage();
	await sheet.setViewportSize({ width: W + 24, height: 600 });
	await sheet.setContent(html);
	const png = await sheet.screenshot({ fullPage: true });
	await sheet.close();
	return png;
}
