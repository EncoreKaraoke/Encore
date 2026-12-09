// The `component` project (05 §4.2, QA-08, QA-09): every /components/enc section, in every frame, text size, phase
// and motion setting, passes quality(page) and axe-core WCAG 2.2 AA. The section list is read from the frame page,
// which builds it from the gallery's own import.meta.glob (DS-25), so a new section file is tested with no edit here.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { t } from '$lib/copy';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures, type QualityOptions } from '../parity/quality';
import {
	DUE,
	FRAMES,
	PHASES,
	TEXT_SIZES,
	frameQuery,
	type FrameName,
	type FrameParams
} from '$lib/gallery/enc/registry';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SURFACE: Record<FrameName, QualityOptions['surface']> = { phone: 'phone', wide: 'wide', tv: 'tv' };
// The box's own address is data, not copy: C14 shows it beside the QR (02 C14, C-09). The guest string allowed to
// name the app comes from the catalogue (R8, OD-20).
const ENCORE_ALLOWED = ['encore.local', t.state.error.body];

// In order, in one worker: parallel workers would each boot a `vite dev` racing on the shared .svelte-kit output.
test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	// Past vite's one dependency-optimizer reload, so no test's page is reloaded under it.
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame', 'section#C1');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

/** Loads one frame on the test's own fresh page, so quality(page)'s error log belongs to this load alone. */
async function openFrame(page: Page, p: FrameParams): Promise<void> {
	await page.setViewportSize({ width: FRAMES[p.frame].width, height: FRAMES[p.frame].height });
	await page.emulateMedia({ reducedMotion: p.reduceMotion ? 'reduce' : 'no-preference' });
	await watchQuality(page);
	await page.goto(`${gallery.baseURL}/components/enc/frame?${frameQuery(p)}`, { waitUntil: 'networkidle' });
	await page.locator('[data-section]').first().waitFor();
}

for (const frame of Object.keys(FRAMES) as FrameName[])
	for (const text of TEXT_SIZES)
		for (const phase of PHASES)
			for (const reduceMotion of [false, true]) {
				const label = `${frame} ${FRAMES[frame].width}×${FRAMES[frame].height}, text ${text}, ${phase}, motion ${reduceMotion ? 'reduce' : 'on'}`;
				// One load per combination with every section of the frame on it: per-section loads cost 31× the time,
				// and each failure already names its element (axe's target sits under a `section#<id>`).
				test(`QA-08, QA-09: every section passes quality and axe at ${label}`, async ({ page }) => {
					await openFrame(page, { frame, text, phase, reduceMotion, section: null });
					expect(await page.locator('[data-section]').count()).toBeGreaterThan(0);
					// The focus walk reaches every stop (#2203), so it runs once per frame size, here, not under each combination.
					const walk = text === 100 && phase === 'peak' && !reduceMotion;
					const q = await quality(page, {
						surface: SURFACE[frame],
						// TV-21: C11's live wipe runs on the song clock, each word's edge at its own time, so a line's wipe
						// lasts the line (past the TV's 1.5 s UI budget). It is the song's progress, so reduced motion keeps
						// it too, as c11-engine.spec drives it.
						...(frame === 'tv'
							? {
									motionExceptions: '[data-motion-exception], .ly-wipe, .ly-fill',
									progress: '[role=progressbar], [data-progress], .ly-wipe, .ly-fill'
								}
							: {}),
						encoreAllowed: ENCORE_ALLOWED,
						...(walk ? {} : { skip: ['focus'] as const })
					});
					// TV-74's unshown looks (BottomBand's --unshown, 0.001) are painted ahead and paint nothing, as quality()
					// reads them (#3682); axe would read one as faint text. They are left out of axe as they are of quality().
					await page.evaluate(() => {
						for (const el of document.body.querySelectorAll('*')) {
							if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
							let opacity = 1;
							for (let a: Element | null = el; a; a = a.parentElement) opacity *= Number(getComputedStyle(a).opacity);
							if (opacity * 255 < 0.5) el.setAttribute('data-axe-unshown', '');
						}
					});
					const axe = await new AxeBuilder({ page }).exclude('[data-axe-unshown]').withTags(WCAG_22_AA).analyze();
					const found = [
						...(q.length ? [formatFailures(q)] : []),
						...axe.violations.map(
							(v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`
						)
					];
					expect(found, found.join('\n')).toEqual([]);
				});
			}

test('QA-08: the project tests every part due at GATE-2, read from the gallery page', async ({ page }) => {
	// A TV-only section shows only in the TV frame (DL-BLD-08), so the parts are counted over the frames together.
	const ids = new Set<string>();
	for (const frame of Object.keys(FRAMES) as FrameName[]) {
		await openFrame(page, { frame, text: 100, phase: 'peak', reduceMotion: false, section: null });
		for (const id of await page.locator('[data-section]').evaluateAll((els) => els.map((e) => e.id))) ids.add(id);
	}
	for (const d of DUE) expect([...ids]).toContain(d.id);
});

test('QA-09: an injected button with no name fails axe', async ({ page }) => {
	await openFrame(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'C8' });
	await page.evaluate(() => document.querySelector('[data-section="C8"]')!.append(document.createElement('button')));
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	expect(axe.violations.map((v) => v.id)).toContain('button-name');
});

// The frame loads its surface's own stylesheet: tv.css on the TV frame, so a TV part shows TV-39's rice ring.
for (const [frame, token] of [
	['phone', '--enc-color-accent-focus'],
	['tv', '--enc-color-accent-focus-tv']
] as const)
	test(`TV-39: the ${frame} frame draws its surface's ring (${token})`, async ({ page }) => {
		await openFrame(page, { frame, text: 100, phase: 'peak', reduceMotion: false, section: null });
		const ring = await page.evaluate((token) => {
			const b = Object.assign(document.createElement('button'), { textContent: 'Ring' });
			document.querySelector('[data-section]')!.append(b);
			b.focus();
			const probe = document.createElement('span');
			probe.style.color = `var(${token})`;
			b.after(probe);
			const r = { visible: b.matches(':focus-visible'), got: getComputedStyle(b).outlineColor };
			return { ...r, want: getComputedStyle(probe).color };
		}, token);
		expect(ring.visible).toBe(true);
		expect(ring.got).toBe(ring.want);
	});

// #3682: a look drawn ahead at 0.001 opacity (TV-74) paints nothing, so it has no contrast to measure; seen, it does.
test('QA-08: injected low-contrast text is skipped at 0.001 opacity and fails at 0.5', async ({ page }) => {
	await openFrame(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'C8' });
	const contrast = async (opacity: string) => {
		await page.evaluate((o) => {
			document.querySelector('#faint')?.remove();
			const p = Object.assign(document.createElement('p'), { id: 'faint', textContent: 'Faint' });
			p.style.cssText = `opacity:${o};color:#777;background:#888`;
			document.querySelector('[data-section="C8"]')!.append(p);
		}, opacity);
		const failures = await quality(page, { surface: 'phone' });
		return failures.filter((f) => f.check === 'contrast' && f.message.includes('"Faint"'));
	};
	expect(await contrast('0.001')).toEqual([]);
	expect(await contrast('0.5')).toHaveLength(1);
});

test('QA-08: an injected 40 px button fails the tap-target check', async ({ page }) => {
	await openFrame(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'C8' });
	await page.evaluate(() => {
		const b = Object.assign(document.createElement('button'), { textContent: 'Go' });
		b.style.cssText = 'width:40px;height:40px;padding:0';
		document.querySelector('[data-section="C8"]')!.append(b);
	});
	const failures = await quality(page, { surface: 'phone' });
	expect(failures.filter((f) => f.check === 'tap-target').map((f) => f.message)).toEqual([
		expect.stringContaining('40 × 40 px, under 44 × 44')
	]);
});
