/**
 * ENC-NGTV-006 (#6056), NEW-08 tiers 2-4 on the real server with real `react` ops, streamed as a held button does (at
 * most 4 ops a second, each `n` cheers). The TV is sampled in the page every 100 ms, so a state that lives between
 * Playwright round trips is still seen.
 * AT-TV-15: from 8 in 3 s icons rise in the side and bottom margins only; none enters the safe frame.
 * AT-TV-16: from 25 in 5 s the edge glows on the beat in the dominant kind's colour, and the tally "xN" shows under the
 *   lyrics without touching a lyric line.
 * AT-TV-17: tier 3 held 8 s brings the max-hype moment, up to 4 s in the dominant kind's form, then 30 s before another.
 * AT-TV-18: reduced motion: no particles; a still glow and the count.
 * AT-TV-19: over a long storm no more than 48 particles show (frame times are logged; budgets block nothing).
 */
import { test, expect } from '../../world/fixtures';
import { stage } from '../../world/reactions';
import type { Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';

interface Sample {
	t: number;
	tier: number;
	kind: string;
	pts: number;
	/** Particles whose box enters the safe frame (the scene's rect). */
	inFrame: number;
	/** The first of them: its classes and box, and the frame's. */
	bad: string[];
	edges: string[];
	forms: string[];
	glow: number;
	glowKind: string;
	glowRunning: boolean;
	tally: string;
	/** The tally's box overlaps a lyric row's. */
	tallyHits: number;
	stack: string[];
	more: string;
	header: string;
}

/** Streams `perSec` cheers of `kind` a second for `secs` from `page`, as at most 4 ops a second (`n` each). */
function stream(page: Page, kind: string, perSec: number, secs: number): Promise<number> {
	return page.evaluate(
		({ kind, perSec, secs }) =>
			new Promise<number>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
				let acked = 0;
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onmessage = (m) => {
					const f = JSON.parse(String(m.data));
					if (f.t === 'ack') acked++;
					if (f.t !== 'snapshot') return;
					const turnId = f.room?.now?.turnId;
					if (!turnId) return (ws.close(), resolve(0));
					const ops = Math.min(4, perSec);
					const n = Math.max(1, Math.min(8, Math.round(perSec / ops)));
					let sent = 0;
					const id = setInterval(() => {
						ws.send(JSON.stringify({ t: 'cmd', opId: crypto.randomUUID(), op: { op: 'react', turnId, kind, n } }));
						if (++sent >= ops * secs) {
							clearInterval(id);
							setTimeout(() => (ws.close(), resolve(acked)), 500);
						}
					}, 1000 / ops);
				};
				ws.onerror = () => reject(new Error('socket error'));
			}),
		{ kind, perSec, secs }
	);
}

async function startSampling(tv: Page): Promise<void> {
	await tv.evaluate(() => {
		const w = window as unknown as { __s: unknown[]; __t0: number; __frames: number[] };
		w.__s = [];
		w.__frames = [];
		w.__t0 = performance.now();
		let last = performance.now();
		const frame = (now: number) => {
			w.__frames.push(Math.round((now - last) * 10) / 10);
			last = now;
			requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
		const hit = (a: DOMRect, b: DOMRect) =>
			a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
		setInterval(() => {
			const fx = document.querySelector('[data-tv-fx]');
			const scene = document.querySelector('main.scene')!.getBoundingClientRect();
			const pts = [...document.querySelectorAll('[data-tv-fx] .pt')];
			const glows = [...document.querySelectorAll('[data-tv-fx] .glow')];
			const tally = document.querySelector('[data-tv-tally]');
			const rows = [...document.querySelectorAll('.lyrics .ly')].map((r) => r.getBoundingClientRect());
			const flurry = document.querySelector('[data-tv-flurry]');
			w.__s.push({
				t: Math.round(performance.now() - w.__t0),
				tier: Number(fx?.getAttribute('data-tier') ?? 0),
				kind: fx?.getAttribute('data-kind') ?? '',
				pts: pts.length,
				inFrame: pts.filter((p) => {
					const r = p.getBoundingClientRect();
					return getComputedStyle(p).opacity !== '0' && hit(r, scene);
				}).length,
				bad: pts
					.filter((p) => getComputedStyle(p).opacity !== '0' && hit(p.getBoundingClientRect(), scene))
					.map((p) => {
						const r = p.getBoundingClientRect();
						return `${p.className} ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)} in ${Math.round(scene.left)},${Math.round(scene.top)},${Math.round(scene.right)},${Math.round(scene.bottom)}`;
					})
					.slice(0, 2),
				edges: [...new Set(pts.map((p) => [...p.classList].find((c) => c.startsWith('e-')) ?? ''))].sort(),
				forms: [...new Set(pts.map((p) => [...p.classList].find((c) => c.startsWith('f-')) ?? ''))].sort(),
				glow: glows.length,
				glowKind: glows[0] ? ([...glows[0].classList].find((c) => c.startsWith('k-')) ?? '') : '',
				glowRunning: glows.some((g) => g.getAnimations().some((a) => a.playState === 'running')),
				tally: tally?.textContent?.trim() ?? '',
				tallyHits: tally ? rows.filter((r) => hit(r, tally.getBoundingClientRect())).length : 0,
				stack: flurry ? [...flurry.querySelectorAll('[data-sk]')].map((s) => s.getAttribute('data-sk')!) : [],
				more: flurry?.querySelector('.more')?.textContent ?? '',
				header: document.querySelector('[data-tv-header] [data-slot="cheers"]')?.textContent?.trim() ?? ''
			});
		}, 100);
	});
}
const samples = (tv: Page) => tv.evaluate(() => (window as unknown as { __s: Sample[] }).__s);
const frames = (tv: Page) => tv.evaluate(() => (window as unknown as { __frames: number[] }).__frames);

/** `count` screenshots `gap` ms apart into the test's output, for the GIF and filmstrip. */
async function film(tv: Page, name: string, count: number, gap: number): Promise<void> {
	for (let i = 0; i < count; i++) {
		const at = Date.now();
		await tv.screenshot({ path: test.info().outputPath(`${name}/f${String(i).padStart(3, '0')}.png`) });
		await tv.waitForTimeout(Math.max(0, gap - (Date.now() - at)));
	}
}

/** T-04 §8 during a storm: every layer promoted for overlap, as "reason WxH <node>" (none is expected). */
async function overlaps(tv: Page): Promise<string[]> {
	const cdp = await tv.context().newCDPSession(tv);
	try {
		type Layer = { layerId: string; width: number; height: number; backendNodeId?: number };
		let layers: Layer[] = [];
		cdp.on('LayerTree.layerTreeDidChange', (e) => void (e.layers && (layers = e.layers as Layer[])));
		await cdp.send('LayerTree.enable');
		await tv.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		await tv.waitForTimeout(300);
		const out = await Promise.all(
			layers.map(async (l) => {
				const ids = await cdp
					.send('LayerTree.compositingReasons', { layerId: l.layerId })
					.then((r) => r.compositingReasonIds ?? [])
					.catch(() => [] as string[]);
				const bad = ids.filter((r) => /overlap/i.test(r));
				if (!bad.length) return [];
				const node = l.backendNodeId
					? await cdp
							.send('DOM.describeNode', { backendNodeId: l.backendNodeId })
							.then((d) => `${d.node.localName}.${(d.node.attributes ?? []).join(' ')}`)
							.catch(() => '?')
					: '-';
				return bad.map((r) => `${r} ${l.width}x${l.height} ${node}`);
			})
		);
		return out.flat();
	} finally {
		await cdp.detach();
	}
}

const spans = (s: Sample[], tier: number) => {
	const out: { from: number; to: number }[] = [];
	for (const x of s) {
		const last = out.at(-1);
		if (x.tier === tier) {
			if (last && x.t - last.to <= 150) last.to = x.t;
			else out.push({ from: x.t, to: x.t });
		}
	}
	return out;
};

test('AT-TV-15, AT-TV-16, AT-TV-17, AT-TV-19: a storm climbs to tier 4 and back in the margins, the glow and the tally', async ({
	world
}) => {
	test.setTimeout(300_000);
	const { worker, fans, tv } = await stage(world, 2);
	try {
		await tv.setViewportSize({ width: 1920, height: 1080 });
		await expect(tv.locator('[data-tv-fx]')).toBeAttached({ timeout: 10_000 });
		await startSampling(tv);

		// Tier 2: 4 a second (12 in 3 s), mixed kinds.
		const flurry = Promise.all([stream(fans[0]!, 'clap', 2, 5), stream(fans[1]!, 'love', 2, 5)]);
		await expect(tv.locator('[data-tv-fx][data-tier="2"]')).toBeAttached({ timeout: 8_000 });
		await expect(tv.locator('[data-tv-fx] .pt').first()).toBeAttached({ timeout: 3_000 });
		expect(await overlaps(tv), 'tier 2: a layer promoted for overlap').toEqual([]);
		await film(tv, 'flurry', 20, 120);
		await flurry;

		// Tier 3 then 4: On fire at 12 a second, for 50 s (two max-hype moments 30 s apart).
		const storm = Promise.all([stream(fans[0]!, 'fire', 8, 50), stream(fans[1]!, 'clap', 4, 50)]);
		await expect(tv.locator('[data-tv-fx][data-tier="3"]')).toBeAttached({ timeout: 8_000 });
		await expect(tv.locator('[data-tv-tally]')).toBeVisible();
		expect(await overlaps(tv), 'tier 3: a layer promoted for overlap').toEqual([]);
		await film(tv, 'frenzy', 20, 120);
		await expect(tv.locator('[data-tv-fx][data-tier="4"]')).toBeAttached({ timeout: 12_000 });
		expect(await overlaps(tv), 'tier 4: a layer promoted for overlap').toEqual([]);
		await film(tv, 'max-fire', 25, 120);
		await storm;
		// Quiet: it decays a tier every 3 s; the glow fades.
		await expect(tv.locator('[data-tv-fx][data-tier="1"]')).toBeAttached({ timeout: 15_000 });
		await expect(tv.locator('[data-tv-fx] .glow')).toHaveCount(0, { timeout: 2_000 });
		await expect(tv.locator('[data-tv-fx] .pt')).toHaveCount(0, { timeout: 4_000 });

		const s = await samples(tv);
		const ft = await frames(tv);
		writeFileSync(test.info().outputPath('samples.json'), JSON.stringify(s));
		writeFileSync(test.info().outputPath('frames.json'), JSON.stringify(ft));

		// AT-TV-15: particles at tier 2, in the side and bottom margins only, none in the frame.
		const t2 = s.filter((x) => x.tier === 2);
		expect(
			t2.some((x) => x.pts > 0),
			'no particle at tier 2'
		).toBe(true);
		expect([...new Set(t2.flatMap((x) => x.edges))].sort()).toEqual(['e-b', 'e-l', 'e-r']);
		expect(
			s.filter((x) => x.inFrame > 0).flatMap((x) => x.bad),
			'a particle entered the safe frame'
		).toEqual([]);
		expect(
			t2.some((x) => x.stack.length >= 2 && /^\+\d+$/.test(x.more)),
			'tier 2 stacks kinds with "+N"'
		).toBe(true);

		// AT-TV-16: tier 3 glows on the beat in On fire's colour; the tally reads "xN" and touches no lyric line.
		const t3 = s.filter((x) => x.tier === 3);
		expect(t3.every((x) => x.glow === 4)).toBe(true);
		expect(t3.filter((x) => x.kind === 'fire').every((x) => x.glowKind === 'k-fire')).toBe(true);
		expect(
			t3.some((x) => x.glowRunning),
			'the glow never pulsed'
		).toBe(true);
		expect(t3.every((x) => /^x\d+$/.test(x.tally))).toBe(true);
		expect(
			s.filter((x) => x.tallyHits > 0),
			'the tally touched a lyric line'
		).toEqual([]);
		expect(
			t3.every((x) => x.more === ''),
			'tier 3 keeps the stack with no number'
		).toBe(true);

		// AT-TV-17: tier 4 up to 4 s, in flames; the next not before 30 s after.
		const max = spans(s, 4);
		expect(max.length, 'tier 4 never came, or came once in 50 s').toBeGreaterThanOrEqual(2);
		// Sampled every 100 ms: a span reads up to one sample long.
		for (const m of max) expect(m.to - m.from, 'tier 4 ran past 4 s').toBeLessThanOrEqual(4_100);
		expect(max[1]!.from - max[0]!.to, 'tier 4 came again inside 30 s').toBeGreaterThanOrEqual(29_800);
		expect(
			s.filter((x) => x.tier === 4).some((x) => x.forms.includes('f-flame')),
			'no flames'
		).toBe(true);

		// AT-TV-19: the cap holds the whole storm.
		expect(Math.max(...s.map((x) => x.pts))).toBeLessThanOrEqual(48);
		expect(Math.max(...t2.map((x) => x.pts))).toBeLessThanOrEqual(24);
		const sorted = [...ft].sort((a, b) => a - b);
		console.log(
			`AT-TV-19 frames: n=${ft.length} p50=${sorted[Math.floor(sorted.length / 2)]} p95=${sorted[Math.floor(sorted.length * 0.95)]} max=${sorted.at(-1)}`
		);
	} finally {
		await worker.stop();
	}
});

test('AT-TV-18: reduced motion shows no particles; tiers 2-4 are a still glow and the count', async ({ world }) => {
	test.setTimeout(180_000);
	const { worker, fans, tv } = await stage(world, 2);
	try {
		await tv.emulateMedia({ reducedMotion: 'reduce' });
		await tv.reload();
		await tv.setViewportSize({ width: 1920, height: 1080 });
		await expect(tv.locator('[data-tv-fx]')).toBeAttached({ timeout: 25_000 });
		await startSampling(tv);
		// Two fans: one fan alone never raises a tier (AT-TV-14).
		const storm = Promise.all([stream(fans[0]!, 'star', 8, 14), stream(fans[1]!, 'star', 8, 14)]);
		await expect(tv.locator('[data-tv-fx][data-tier="2"]')).toBeAttached({ timeout: 8_000 });
		await expect(tv.locator('[data-tv-fx] .glow')).toHaveCount(4);
		await expect(tv.locator('[data-tv-fx][data-tier="3"]')).toBeAttached({ timeout: 8_000 });
		await film(tv, 'still', 10, 200);
		await storm;
		const s = await samples(tv);
		writeFileSync(test.info().outputPath('samples.json'), JSON.stringify(s));
		const up = s.filter((x) => x.tier >= 2);
		expect(up.length).toBeGreaterThan(0);
		expect(Math.max(...s.map((x) => x.pts)), 'a particle under reduced motion').toBe(0);
		expect(
			up.every((x) => x.glow === 4 && !x.glowRunning),
			'the glow pulsed under reduced motion'
		).toBe(true);
		expect(
			s.filter((x) => x.tier >= 3).every((x) => /^x\d+$/.test(x.tally)),
			'no count'
		).toBe(true);
	} finally {
		await worker.stop();
	}
});
