// 04 §11 TV-72: the backdrop is static. It is an absolutely positioned `.backdrop` div under `[data-tv-root]`: never a
// promoted layer mid-song, and nothing repaints it, not even at a line change. Being positioned makes it its own paint
// layer, so its paints name `<div.backdrop>`; the stage test asserts that, or the repaint check would see nothing. Its
// one-image and no-radial-gradient halves are the bundle gate's (tv-bundle.mjs). Each check is proved first on a
// fixture page that breaks it.
import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvFixture } from '../../world/tv-fixture-page';
import { openTvRoom } from '../../world/tv-room';
import { songWav } from '../../world/audio';
import { ROOT_REASONS, tvDamage, TV_RATES } from '../../world/tv';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
const BACKDROP = '[data-tv-root] > .backdrop';

/** The compositing reasons of any layer the backdrop at `sel` owns, at every layer-tree change over `ms`. */
async function backdropLayers(page: Page, sel: string, ms = 2_000): Promise<string[]> {
	const cdp = await page.context().newCDPSession(page);
	const { root } = (await cdp.send('DOM.getDocument')) as { root: { nodeId: number } };
	const { nodeId } = (await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel })) as {
		nodeId: number;
	};
	expect(nodeId, `${sel} on the page`).toBeGreaterThan(0);
	const { node } = (await cdp.send('DOM.describeNode', { nodeId })) as { node: { backendNodeId: number } };
	const why = new Set<string>();
	const pending: Promise<void>[] = [];
	cdp.on('LayerTree.layerTreeDidChange', ({ layers }) => {
		for (const l of layers ?? [])
			if (l.backendNodeId === node.backendNodeId)
				pending.push(
					cdp
						.send('LayerTree.compositingReasons', { layerId: l.layerId })
						.then(({ compositingReasonIds = [] }) => {
							for (const r of compositingReasonIds) if (!ROOT_REASONS.has(r)) why.add(r);
						})
						.catch(() => {})
				);
	});
	await cdp.send('LayerTree.enable');
	// A layer of its own for two frames, so a still page reports its tree too.
	await page.evaluate(
		() =>
			new Promise((r) => {
				const probe = document.body.appendChild(document.createElement('i'));
				probe.style.cssText = 'position:fixed;width:1px;height:1px;will-change:transform';
				requestAnimationFrame(() => requestAnimationFrame(() => r(probe.remove())));
			})
	);
	await page.waitForTimeout(ms);
	await Promise.all(pending);
	await cdp.send('LayerTree.disable').catch(() => {});
	return [...why];
}

/** The frames of a `tvDamage` run in which `layer` (its damage name, `<tag.class>`) painted. */
function paintedFrames(testInfo: TestInfo, state: string, rate: number, layer: string): number {
	const damage = JSON.parse(
		testInfo.attachments.find((a) => a.name === `damage-${state}-${rate}x.json`)!.body!.toString()
	) as { frame: number; layer: string }[];
	return new Set(damage.filter((d) => d.layer === layer).map((d) => d.frame)).size;
}

const FIXTURE_BACKDROP = '<div class="backdrop" style="position:absolute;inset:0;background:#123"></div>';

for (const rate of TV_RATES) {
	test(`TV-72 check at ${rate}× CPU: a still backdrop passes; a promoted one and a repainted one fail`, async ({
		page
	}, testInfo) => {
		await openTvFixture(page, `<div data-tv-root>${FIXTURE_BACKDROP}</div>`);
		expect(await backdropLayers(page, BACKDROP, 500)).toEqual([]);
		await tvDamage(page, { seconds: 3, rate, state: 'still', testInfo });
		expect(paintedFrames(testInfo, 'still', rate, '<div.backdrop>')).toBe(0);

		await openTvFixture(page, `<div data-tv-root>${FIXTURE_BACKDROP}</div>`, '.backdrop{will-change:transform}');
		expect(await backdropLayers(page, BACKDROP, 500)).not.toEqual([]);

		await openTvFixture(
			page,
			`<div data-tv-root>${FIXTURE_BACKDROP}</div>`,
			'',
			`let n=0;setInterval(()=>{document.querySelector('.backdrop').style.background=++n%2?'#124':'#123'},500)`
		);
		await tvDamage(page, { seconds: 3, rate, state: 'repainted', testInfo });
		expect(paintedFrames(testInfo, 'repainted', rate, '<div.backdrop>')).toBeGreaterThan(0);
	});

	test(`TV-72: at theo, ${rate}× CPU, over 12 s mid-song the backdrop is no layer and never repaints`, async ({
		browser,
		world
	}, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: { reactions: '0' },
			motion: 'no-preference',
			wav: songWav()
		});
		try {
			await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
			await expect(tv.page.locator(BACKDROP)).toHaveCount(1);
			// Positioned, so its own paint layer: its paints name it, not an ancestor.
			expect(await tv.page.locator(BACKDROP).evaluate((el) => getComputedStyle(el).position)).toBe('absolute');
			expect(await backdropLayers(tv.page, BACKDROP), "the backdrop's compositing reasons").toEqual([]);
			// Two or three line changes in the trace: a swap repaints its rows, never the backdrop under them.
			await tvDamage(tv.page, { seconds: 12, rate, state: 'T-04 backdrop', testInfo });
			expect(paintedFrames(testInfo, 'T-04 backdrop', rate, '<div.backdrop>'), 'frames the backdrop painted in').toBe(
				0
			);
		} finally {
			await tv.close();
		}
	});
}
