import type { Locator, Page } from '@playwright/test';

/** For a PR's frames only: a screenshot with each switch's `::after` tap box outlined (it draws nothing of its own). */
export async function shotWithSwitchHits(page: Page, path: string): Promise<void> {
	const tag = await page.addStyleTag({
		content: '[data-slot="switch"]::after { content: ""; outline: 1px dashed magenta; }'
	});
	await page.screenshot({ path });
	await tag.evaluate((el) => (el as Element).remove());
}

/** A control's drawn box, its hit extent through its centre (what `elementFromPoint` gives the control or a child,
 *  so a `::after` tap box counts, as the measured gate reads it), and the `--enc-size-tap-min` floor. */
export interface Hit {
	drawn: { w: number; h: number };
	hit: { w: number; h: number };
	tapMin: number;
}

export function hitExtent(control: Locator): Promise<Hit> {
	return control.evaluate((el) => {
		el.scrollIntoView({ block: 'center', inline: 'center' });
		const r = el.getBoundingClientRect();
		const cx = Math.round(r.left + r.width / 2);
		const cy = Math.round(r.top + r.height / 2);
		const mine = (x: number, y: number) => {
			const at = document.elementFromPoint(x, y);
			return !!at && (at === el || el.contains(at));
		};
		const reach = (dx: number, dy: number) => {
			let n = 0;
			while (mine(cx + (n + 1) * dx, cy + (n + 1) * dy)) n++;
			return n;
		};
		const tapMin = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--enc-size-tap-min'));
		return {
			drawn: { w: r.width, h: r.height },
			hit: mine(cx, cy) ? { w: reach(-1, 0) + reach(1, 0) + 1, h: reach(0, -1) + reach(0, 1) + 1 } : { w: 0, h: 0 },
			tapMin
		};
	});
}
