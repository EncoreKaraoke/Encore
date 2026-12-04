// ENC-DS-130 (02 §9, DS-21, DS-22a): the phone motion scan over every gallery state. No finite animation or transition
// on a phone or wide frame runs over 400 ms (duration + delay, per iteration) unless it sits under one of the two named
// exceptions, and no other `data-motion-exception` value exists. It reads what each element DECLARES (computed
// styles, so a press, open or success transition counts before it runs) and what the page ran.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { FRAMES, PHASES, frameQuery, type FrameName } from '$lib/gallery/enc/registry';
import { MOTION_EXCEPTIONS } from '$lib/design/motion';

const BUDGET_MS = 400;
const APP_FRAMES = (Object.keys(FRAMES) as FrameName[]).filter((f) => FRAMES[f].surface === 'app');

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame', 'section#C1');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

/** Every over-budget finite motion in the page, and every exception attribute that is not one of the two names. */
function scan(page: Page, names: readonly string[], budget: number) {
	return page.evaluate(
		({ names, budget }) => {
			const seconds = (v: string) =>
				v.split(',').map((s) => (s.trim().endsWith('ms') ? parseFloat(s) : parseFloat(s) * 1000));
			const pairs = (d: string, l: string, n?: string) => {
				const ds = seconds(d);
				const ls = seconds(l);
				const ns = n?.split(',').map((s) => s.trim());
				return ds.map((ms, i) => ({ ms: ms + (ls[i % ls.length] ?? 0), infinite: ns?.[i % ns.length] === 'infinite' }));
			};
			const exempt = names.map((n) => `[data-motion-exception="${n}"]`).join(', ');
			const describe = (el: Element) =>
				`${el.closest('[data-section]')?.id ?? '?'} ${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`;
			const out: string[] = [];
			for (const el of document.querySelectorAll('[data-ui="enc"] *')) {
				const unknown = el.getAttribute('data-motion-exception');
				if (unknown !== null && !names.includes(unknown)) out.push(`unnamed exception "${unknown}" on ${describe(el)}`);
				if (el.closest(exempt)) continue;
				for (const pseudo of [null, '::before', '::after']) {
					const s = getComputedStyle(el, pseudo);
					const motions = [
						...pairs(s.transitionDuration, s.transitionDelay).map((m) => ({ ...m, kind: 'transition' })),
						...(s.animationName === 'none'
							? []
							: pairs(s.animationDuration, s.animationDelay, s.animationIterationCount).map((m) => ({
									...m,
									kind: `animation ${s.animationName}`
								})))
					];
					for (const m of motions)
						if (!m.infinite && m.ms > budget) out.push(`${m.kind} ${m.ms} ms on ${describe(el)}${pseudo ?? ''}`);
				}
			}
			for (const a of document.getAnimations()) {
				const effect = a.effect as KeyframeEffect | null;
				const t = effect?.getComputedTiming();
				const el = effect?.target;
				if (!t || !Number.isFinite(t.iterations) || !el || el.closest(exempt)) continue;
				const ms = Number(t.duration) + (t.delay ?? 0);
				if (ms > budget)
					out.push(`running ${(a as CSSAnimation).animationName ?? 'animation'} ${ms} ms on ${describe(el)}`);
			}
			return [...new Set(out)];
		},
		{ names, budget }
	);
}

for (const frame of APP_FRAMES)
	for (const phase of PHASES)
		test(`DS-21: no finite phone motion over 400 ms outside the two exceptions, ${frame}, ${phase}`, async ({
			page
		}) => {
			await page.setViewportSize({ width: FRAMES[frame].width, height: FRAMES[frame].height });
			await page.goto(
				`${gallery.baseURL}/components/enc/frame?${frameQuery({ frame, text: 100, phase, reduceMotion: false, section: null })}`,
				{ waitUntil: 'networkidle' }
			);
			await page.locator('[data-section]').first().waitFor();
			const found = await scan(page, MOTION_EXCEPTIONS, BUDGET_MS);
			expect(found, found.join('\n')).toEqual([]);
		});

test('DS-21: the scan catches a long transition, a long animation and an unnamed exception, and spares the two names', async ({
	page
}) => {
	await page.setContent(`<div data-ui="enc">
		<style>@keyframes k { to { opacity: 0 } }</style>
		<p id="t" style="transition: opacity 0.5s 0.1s">long</p>
		<p id="a" style="animation: k 300ms 200ms 2">long per iteration</p>
		<p id="loop" style="animation: k 3s infinite">loop</p>
		<p id="ok" style="transition: opacity 400ms">at budget</p>
		<div data-motion-exception="flicker-on"><p style="animation: k 1.6s">named</p></div>
		<div data-motion-exception="sparkle"><p style="transition: opacity 1s">unnamed</p></div>
	</div>`);
	const found = await scan(page, MOTION_EXCEPTIONS, BUDGET_MS);
	expect(found).toEqual([
		'transition 600 ms on ? p',
		'animation k 500 ms on ? p',
		'unnamed exception "sparkle" on ? div',
		'transition 1000 ms on ? p',
		'running k 500 ms on ? p'
	]);
});
