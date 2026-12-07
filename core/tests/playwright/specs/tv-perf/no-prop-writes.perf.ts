// TV-56 (04 §11): no per-frame CSS custom-property writes. `CSSStyleDeclaration.prototype.setProperty` is wrapped
// before the page's own code. At each CPU rate, over 60 s of `theo` after the first line, nothing calls it with a `--`
// name. A row's `style:--sung` is written once as it mounts (Svelte sets `cssText` then); `setProperty` is only a value
// changing.
import { test, expect } from '../../world/fixtures';
import { resumeStageAudio } from '../../world/audio';
import { openTvRoom } from '../../world/tv-room';
import { TV_RATES } from '../../world/tv';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

interface Writes {
	on: boolean;
	/** Each `--` write once counting is on: the property and the caller's frame. */
	props: { name: string; site: string }[];
}

function countPropWrites() {
	const W: Writes = { on: false, props: [] };
	(window as unknown as { __writes: Writes }).__writes = W;
	const set = CSSStyleDeclaration.prototype.setProperty;
	CSSStyleDeclaration.prototype.setProperty = function (name: string, ...rest: [string | null, string?]) {
		if (W.on && name.startsWith('--'))
			W.props.push({ name, site: (new Error().stack ?? '').split('\n')[2]?.trim() ?? '' });
		return set.call(this, name, ...rest);
	};
}

for (const rate of TV_RATES)
	test(`TV-56: theo at ${rate}× CPU for 60 s after the first line: no setProperty of a custom property`, async ({
		world,
		browser
	}) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: { reactions: '0' },
			motion: 'no-preference',
			init: countPropWrites
		});
		try {
			await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
			await resumeStageAudio(tv.page);
			await (await tv.ctx.newCDPSession(tv.page)).send('Emulation.setCPUThrottlingRate', { rate });
			const swaps = await tv.page.evaluate(async () => {
				let n = 0;
				new MutationObserver((r) => void (n += r.length)).observe(
					document.querySelector('[data-screen="T-04"] .lyrics')!,
					{
						childList: true,
						attributeFilter: ['data-role'],
						subtree: true
					}
				);
				(window as unknown as { __writes: Writes }).__writes.on = true;
				await new Promise((r) => setTimeout(r, 60_000));
				return n;
			});
			const { props } = await tv.page.evaluate(() => (window as unknown as { __writes: Writes }).__writes);
			const named = props.map((p) => `${p.name} from ${p.site}`);
			console.log(`TV-56: ${swaps} lyric-stack changes, ${props.length} custom-property writes`);
			// theo swaps a line every few seconds: the song ran.
			expect(swaps, 'lyric-stack changes over the 60 s').toBeGreaterThanOrEqual(3);
			expect([...new Set(named)], 'setProperty("--…") calls during the song').toEqual([]);
		} finally {
			await tv.close();
		}
	});
