// #5641's motion rows: each `WRAP_DOC` line (too wide for TV-08's two rows, so the fit wraps them) played in real time
// on C11's live engine, filmed by CDP screencast, with each visual line's sung share sampled every rendered frame.
// WRAP_FILM=<dir> runs it and writes what `ui:review:publish-media --realtime` takes, per case: realtime.gif,
// filmstrip-realtime.png (the trace as a chart, then 8 frames) and metrics.json. Any other run skips it.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { encodeRealtimeGif, type RawFrame } from '../playwright/world/motion-realtime';
import { frameQuery } from '$lib/gallery/enc/registry';
import { WRAP_LINE_SEC, WRAP_LINES } from '$lib/gallery/enc/wrap-doc';

const OUT = process.env.WRAP_FILM;
test.skip(!OUT, 'WRAP_FILM not set');

const VIEW = { width: 960, height: 540 };
const LEAD_MS = 400;
const WINDOW_MS = WRAP_LINE_SEC * 1000 + LEAD_MS + 300;
const CASES = [
	...WRAP_LINES.map((l) => ({ ...l, text: 130 as const })),
	...WRAP_LINES.filter((l) => ['latin-worded-long', 'korean-worded'].includes(l.name)).map((l) => ({
		...l,
		text: 100 as const
	}))
];

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?frame=tv&section=C11', '[data-case="live"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

type Clock = { seek(s: number): void; pause(): void; play(): void };
/** One rendered frame: each visual line's sung share (0..1), in reading order, across the lit line's rows. */
type Sample = { t: number; lines: number[] };

for (const c of CASES)
	test(`film: ${c.name} at ${c.text} %`, async ({ browser }) => {
		test.setTimeout(90_000);
		const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
		const page = await ctx.newPage();
		const q = frameQuery({ frame: 'tv', text: c.text, phase: 'peak', reduceMotion: true, section: 'C11' });
		await page.goto(`${gallery.baseURL}/components/enc/frame?${q}&case=live-wrap`, { waitUntil: 'networkidle' });
		await page.waitForFunction(() => 'encWrapClock' in window && document.fonts.status === 'loaded');
		// Parked just before the line, so it is mounted, fitted and (with the fix) cut before it is sung.
		await page.evaluate(
			(s) => {
				const k = (window as never as { encWrapClock: Clock }).encWrapClock;
				k.seek(s);
				k.pause();
			},
			c.start - LEAD_MS / 1000
		);
		await page.waitForTimeout(800);
		const box = (await page.locator('[data-case="live-wrap"] .lyrics').boundingBox())!;
		const clip = {
			x: Math.floor(box.x),
			y: Math.floor(box.y),
			width: Math.ceil(box.width),
			height: Math.ceil(box.height)
		};

		const cdp = await ctx.newCDPSession(page);
		const shots: { at: number; data: string }[] = [];
		cdp.on('Page.screencastFrame', (f) => {
			shots.push({ at: (f.metadata.timestamp ?? Date.now() / 1000) * 1000, data: f.data });
			void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
		});
		await cdp.send('Page.startScreencast', { format: 'png', maxWidth: VIEW.width, maxHeight: VIEW.height });
		const epoch0 = await page.evaluate(() => {
			const w = window as unknown as { __wf: Sample[]; __wfOn: boolean; encWrapClock: Clock };
			w.__wf = [];
			w.__wfOn = true;
			const t0 = performance.now();
			const tick = () => {
				if (!w.__wfOn) return;
				const ly = document.querySelector('[data-case="live-wrap"] .ly[data-role="cur"]');
				const lines: number[] = [];
				for (const row of ly ? [...ly.querySelectorAll('.row')] : []) {
					const rb = row.getBoundingClientRect();
					const sungTo = Math.min(row.querySelector('.ly-wipe')!.getBoundingClientRect().right, rb.right) - rb.left;
					const range = document.createRange();
					range.selectNodeContents(row.querySelector('.ly-base')!);
					const tops = new Map<number, [number, number]>();
					for (const r of range.getClientRects()) {
						const [l, rr] = tops.get(Math.round(r.top)) ?? [r.left, r.right];
						tops.set(Math.round(r.top), [Math.min(l, r.left), Math.max(rr, r.right)]);
					}
					for (const [l, r] of tops.values())
						lines.push(Math.min(1, Math.max(0, (sungTo - (l - rb.left)) / Math.max(r - l, 1))));
				}
				w.__wf.push({ t: performance.now() - t0, lines });
				requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
			w.encWrapClock.play();
			return performance.timeOrigin + t0;
		});
		await page.waitForTimeout(WINDOW_MS);
		await cdp.send('Page.stopScreencast');
		const samples = await page.evaluate(() => {
			const w = window as unknown as { __wf: Sample[]; __wfOn: boolean };
			w.__wfOn = false;
			return w.__wf;
		});
		await cdp.detach().catch(() => {});

		// From the line's start (LEAD_MS in) to its end, the most visual lines part-sung at once, and each line's times.
		const sung = samples.filter((s) => s.t >= LEAD_MS && s.t <= LEAD_MS + WRAP_LINE_SEC * 1000);
		const n = Math.max(0, ...sung.map((s) => s.lines.length));
		const partSung = (s: Sample) => s.lines.filter((x) => x > 0.01 && x < 0.99).length;
		const backwardFrames = sung
			.slice(1)
			.filter((s, i) => s.lines.some((x, j) => x < (sung[i]!.lines[j] ?? 0) - 0.01)).length;
		const perLine = Array.from({ length: n }, (_, j) => {
			const from = sung.find((s) => (s.lines[j] ?? 0) > 0.01)?.t;
			const full = sung.find((s) => (s.lines[j] ?? 0) >= 0.99)?.t;
			const ms = (t?: number) => (t === undefined ? null : Math.round(t - LEAD_MS));
			return { line: j + 1, startsAtMs: ms(from), fullAtMs: ms(full) };
		});
		const summary = {
			visualLines: n,
			mostPartSungAtOnce: Math.max(0, ...sung.map(partSung)),
			backwardFrames,
			perLine
		};
		// The trace every 100 ms: each visual line's sung share in %.
		const trace = Array.from({ length: WRAP_LINE_SEC * 10 + 1 }, (_, i) => sung.find((s) => s.t >= LEAD_MS + i * 100))
			.filter((s): s is Sample => !!s)
			.map((s) => ({ ms: Math.round(s.t - LEAD_MS), pct: s.lines.map((x) => Math.round(x * 1000) / 10) }));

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
		const name = `tv-wrap-${c.name}-${c.text}`;
		const dir = join(resolve(OUT!), name);
		mkdirSync(dir, { recursive: true });
		const gif = encodeRealtimeGif(frames, 'realtime.gif');
		writeFileSync(join(dir, 'realtime.gif'), gif.gif);
		writeFileSync(join(dir, 'filmstrip-realtime.png'), await strip(page, name, frames, trace, summary));
		const metrics = {
			name,
			what: `${c.name} at ${c.text} % text, played in real time on C11's live engine (WRAP_DOC)`,
			url: `/components/enc/frame?frame=tv&section=C11&text=${c.text}&case=live-wrap`,
			viewport: VIEW,
			lineSec: WRAP_LINE_SEC,
			sampledFrames: samples.length,
			gif: { frames: gif.frames, merged: gif.merged, halved: gif.halved },
			summary,
			trace
		};
		writeFileSync(join(dir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
		await ctx.close();
		console.log(`${name}: ${JSON.stringify(summary)}`);
		expect(summary.backwardFrames, 'the sweep never goes back').toBe(0);
	});

const COLOURS = ['#ff5fa2', '#5fd0ff', '#ffd25f', '#8fff8a', '#c49bff', '#ff9b5f'];

/** The contact sheet: each visual line's sung share over the line's 8 s as a chart, then 8 frames across it. */
async function strip(
	page: Page,
	name: string,
	frames: RawFrame[],
	trace: { ms: number; pct: number[] }[],
	summary: object
): Promise<Buffer> {
	const pick = Array.from({ length: 8 }, (_, i) => frames[Math.round((i * (frames.length - 1)) / 7)]!);
	const url = (f: RawFrame) => {
		const p = new PNG({ width: f.width, height: f.height });
		f.data.copy(p.data);
		return `data:image/png;base64,${PNG.sync.write(p).toString('base64')}`;
	};
	const W = 900;
	const H = 180;
	const span = WRAP_LINE_SEC * 1000;
	const x = (ms: number) => 40 + (Math.min(Math.max(ms, 0), span) / span) * (W - 60);
	const y = (pct: number) => 10 + (1 - pct / 100) * (H - 40);
	const n = Math.max(0, ...trace.map((s) => s.pct.length));
	const lines = Array.from({ length: n }, (_, j) => {
		const pts = trace.map((s) => `${x(s.ms)},${y(s.pct[j] ?? 0)}`).join(' ');
		return `<polyline fill="none" stroke="${COLOURS[j % COLOURS.length]}" stroke-width="2" points="${pts}"/>`;
	});
	const keys = Array.from(
		{ length: n },
		(_, j) => `<text x="${50 + j * 90}" y="24" style="fill:${COLOURS[j % COLOURS.length]}">line ${j + 1} sung</text>`
	);
	const ticks = Array.from(
		{ length: WRAP_LINE_SEC + 1 },
		(_, i) => `<text x="${x(i * 1000)}" y="${H - 8}">${i} s</text>`
	);
	const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:12px;background:#111;color:#ddd;font:13px sans-serif;width:${W}px">
<div><b>${name}</b>: each visual line's sung share over the line</div><div style="color:#9a9">${JSON.stringify(summary)}</div>
<svg width="${W}" height="${H}" style="font:11px sans-serif;fill:#aaa"><line x1="40" x2="${W - 20}" y1="${y(0)}" y2="${y(0)}" stroke="#444"/>
<line x1="40" x2="${W - 20}" y1="${y(100)}" y2="${y(100)}" stroke="#444"/><text x="0" y="${y(100) + 4}">100%</text><text x="0" y="${y(0) + 4}">0%</text>
${ticks.join('')}${lines.join('')}${keys.join('')}</svg>
${pick.map((f) => `<div style="margin-top:6px"><div>+${f.ms - LEAD_MS} ms</div><img src="${url(f)}" style="width:${W}px;display:block"></div>`).join('')}</body>`;
	const sheet = await page.context().newPage();
	await sheet.setViewportSize({ width: W + 24, height: 600 });
	await sheet.setContent(html);
	const png = await sheet.screenshot({ fullPage: true });
	await sheet.close();
	return png;
}
