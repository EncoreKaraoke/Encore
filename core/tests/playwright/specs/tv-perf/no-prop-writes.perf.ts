// TV-56 (04 §11): no per-frame CSS custom-property writes. Every way to write one is wrapped before the page's own
// code: `setProperty`, `attributeStyleMap.set`/`append`, and a whole `style` (`cssText`, `setAttribute('style')`). At
// each CPU rate, over 60 s of `theo` after the first line, none writes a `--` property on an element in the page. A
// row's `style:--x` is written whole once as it mounts, before it is in the page; that is counted and logged only.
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
	/** Whole-`style` writes with a `--` property on an element not yet in the page: a mount, logged only. */
	mounts: number;
}

function countPropWrites() {
	const W: Writes = { on: false, props: [], mounts: 0 };
	(window as unknown as { __writes: Writes }).__writes = W;
	const note = (name: string) =>
		W.on && W.props.push({ name, site: (new Error().stack ?? '').split('\n')[3]?.trim() ?? '' });
	const set = CSSStyleDeclaration.prototype.setProperty;
	CSSStyleDeclaration.prototype.setProperty = function (name: string, ...rest: [string | null, string?]) {
		if (name.startsWith('--')) note(name);
		return set.call(this, name, ...rest);
	};
	for (const name of ['set', 'append'] as const) {
		const write = StylePropertyMap.prototype[name];
		StylePropertyMap.prototype[name] = function (
			this: StylePropertyMap,
			prop: string,
			...values: (CSSStyleValue | string)[]
		) {
			if (prop.startsWith('--')) note(`attributeStyleMap.${name} ${prop}`);
			return write.call(this, prop, ...values);
		};
	}
	// A whole `style` written at once names its element only through the getter that handed the declaration out.
	const owner = new WeakMap<CSSStyleDeclaration, Element>();
	for (const proto of [HTMLElement.prototype, SVGElement.prototype]) {
		const d = Object.getOwnPropertyDescriptor(proto, 'style')!;
		Object.defineProperty(proto, 'style', {
			...d,
			get(this: Element) {
				const s = d.get!.call(this) as CSSStyleDeclaration;
				owner.set(s, this);
				return s;
			}
		});
	}
	// A row mounting writes its `style:--x` whole, once, before it is in the page (Svelte's `cssText`): that is not a
	// frame's write. The same write on an element already on screen is.
	const whole = (how: string, text: string, el: Element | undefined) => {
		const names = text.match(/--[\w-]+(?=\s*:)/g);
		if (!names) return;
		if (el?.isConnected) note(`${how} ${names.join(' ')}`);
		else if (W.on) W.mounts++;
	};
	const css = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'cssText')!;
	Object.defineProperty(CSSStyleDeclaration.prototype, 'cssText', {
		...css,
		set(this: CSSStyleDeclaration, text: string) {
			whole('cssText', String(text), owner.get(this));
			css.set!.call(this, text);
		}
	});
	const setAttribute = Element.prototype.setAttribute;
	Element.prototype.setAttribute = function (this: Element, name: string, value: string) {
		if (name.toLowerCase() === 'style') whole("setAttribute('style')", String(value), this);
		return setAttribute.call(this, name, value);
	};
}

for (const rate of TV_RATES)
	test(`TV-56: theo at ${rate}× CPU for 60 s after the first line: no custom-property write on the page`, async ({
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
			const { props, mounts } = await tv.page.evaluate(() => (window as unknown as { __writes: Writes }).__writes);
			const named = props.map((p) => `${p.name} from ${p.site}`);
			console.log(
				`TV-56: ${swaps} lyric-stack changes, ${props.length} custom-property writes, ${mounts} mount-time style writes`
			);
			// theo swaps a line every few seconds: the song ran.
			expect(swaps, 'lyric-stack changes over the 60 s').toBeGreaterThanOrEqual(3);
			expect([...new Set(named)], 'custom-property writes on the page during the song').toEqual([]);
		} finally {
			await tv.close();
		}
	});
