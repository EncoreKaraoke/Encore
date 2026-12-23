// CLAIM 8 your status, read whole (ENC-QA-034). The old claim held the old strip's waiting line at 320 and 390 px and
// went with that strip (#3194); the status lives in the Now bar's line 2 now (C-NOW-01), clamped to one line with
// "…". A clamp is fine for a long song title on line 1, never for where you stand: this reads the RESOLVED box of
// line 2 at both widths, for the next turn that can't be made (no worker is connected, D-11/D-12) and for a place in
// the line, and fails on a cut line or one the pill's action covers. A canary sentence proves the reader sees a cut.
import { test, expect } from '../../world/fixtures';
import { queueReady } from '../../world/actors';
import type { Page } from '@playwright/test';

const L2 = '[data-region="nowbar"] .open .l2';
const WIDTHS = [320, 390];

/** What is wrong with line 2 at this width: cut (its text runs past the clamp) or covered by Clap or Get ready. */
const readLine2 = (page: Page) =>
	page.evaluate((sel) => {
		const l2 = document.querySelector<HTMLElement>(sel);
		if (!l2) return ['no line 2'];
		const bad: string[] = [];
		if (l2.scrollHeight > l2.clientHeight + 1 || l2.scrollWidth > l2.clientWidth + 1)
			bad.push(
				`cut: "${l2.textContent}" needs ${l2.scrollWidth}x${l2.scrollHeight}, has ${l2.clientWidth}x${l2.clientHeight}`
			);
		const r = l2.getBoundingClientRect();
		for (const a of document.querySelectorAll<HTMLElement>('[data-region="nowbar"] :is(.clap, .ready)')) {
			const b = a.getBoundingClientRect();
			if (b.width && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top)
				bad.push(`under the action at ${[b.left, b.top].map(Math.round)}`);
		}
		return bad;
	}, L2);

async function holdsWhole(page: Page, what: string) {
	// The first-time hint stands in for line 2 for its 8 s (R4A-06), and is meant to be cut at 320: measure after it.
	await expect(page.locator(`${L2}.hinted`)).toHaveCount(0, { timeout: 15_000 });
	for (const width of WIDTHS) {
		await page.setViewportSize({ width, height: 640 });
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		expect.soft(await readLine2(page), `CLAIM 8 ${what} at ${width}px`).toEqual([]);
	}
}

test('CLAIM 8 the Now bar reads your status whole at 320 and 390px, a turn that cannot be made and a place in line', async ({
	world
}) => {
	const track = await world.awaitDemoTrack();
	const first = await world.openPhone(`Held${Date.now() % 1_000_000}`);
	await queueReady(first, track.title);
	await first.goto('/');
	// NG-037: the status, then the name's hidden end (". Open the line").
	await expect(first.locator(`${L2} .was`)).toHaveText(/^(Held\s· can't make songs now|Couldn't play\s· spot kept)\./, {
		timeout: 15_000
	});
	await holdsWhole(first, 'the next turn that cannot be made');

	// The reader catches a cut: a sentence no 320 px line holds.
	await first.setViewportSize({ width: 320, height: 640 });
	await first.locator(`${L2} .was`).evaluate((el) => {
		const s = Object.assign(document.createElement('span'), {
			textContent: ' a canary sentence far longer than any status line could ever be at this width'
		});
		// One unbroken line: the status itself may wrap (NG-056), so only a line that can't is a cut.
		s.style.whiteSpace = 'nowrap';
		s.dataset.canary = '';
		el.appendChild(s);
	});
	expect.soft((await readLine2(first)).join('\n'), 'CLAIM 8 the reader missed a cut line').toContain('cut:');
	await first.evaluate(() => document.querySelector('[data-canary]')?.remove());

	// Another song, so the second turn is its own and not the first's Same song? (G-10).
	const other = await world.awaitDemoTrack('bohemian');
	const second = await world.openPhone(`Place${Date.now() % 1_000_000}`);
	await queueReady(second, other.title);
	await second.goto('/');
	await expect(second.locator(`${L2} .was`)).toHaveText(
		/^(You're \w+\s· in \d+ songs?|You're next|Held\s· can't make songs now|Couldn't play\s· spot kept)\./,
		{
			timeout: 15_000
		}
	);
	await holdsWhole(second, 'a place in the line');
});
