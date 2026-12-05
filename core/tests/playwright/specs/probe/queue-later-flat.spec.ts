// THE QUEUE'S LATER LIST AND EMPTY STATE, FLAT (#1429, docs/design/redesign.md §2): rows are ink on the ground with
// one hairline under each, no card surface or border box; the grip still reorders by touch and by keyboard; loading
// the list shifts nothing; and the empty state keeps one filled primary with "Show the night" quiet.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openQueue, queueReady, readySong } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
import type { Page } from '@playwright/test';

const SIZES = [
	{ width: 390, height: 844 },
	{ width: 320, height: 568 }
];

const titles = (page: Page) => page.locator(SEL.queueTitle).allInnerTexts();

/** A touch drag on the grip: CDP touch events, which Chromium turns into `pointerType: 'touch'` pointer events. */
async function touchDrag(page: Page, from: { x: number; y: number }, toY: number): Promise<void> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
	for (let i = 1; i <= 10; i++) {
		await cdp.send('Input.dispatchTouchEvent', {
			type: 'touchMove',
			touchPoints: [{ x: from.x, y: from.y + ((toY - from.y) * i) / 10 }]
		});
		await page.waitForTimeout(16);
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await cdp.detach();
}

test('Later rows are flat, shift nothing as they load, and reorder by touch and by keyboard', async ({ world }) => {
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const maya = await world.openPhone('Maya');
		const ana = await world.openPhone('Ana');
		for (const q of ['caroline', 'prayer', 'bohemian', 'believin']) await readySong(world, maya, q);
		await queueReady(maya, 'caroline');
		// The room's playback, not a phone: Maya's is on /turn now, and with no TV the Now bar names the TV, not the song.
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).toBeTruthy();
		await queueReady(ana, 'prayer');
		await queueReady(maya, 'bohemian');
		await queueReady(ana, 'believin');

		for (const size of SIZES) {
			await ana.setViewportSize(size);
			await ana.addInitScript(() => {
				type Rect = { y: number; height: number };
				type Source = { node: Node | null; previousRect: Rect; currentRect: Rect };
				type Shift = { value: number; hadRecentInput: boolean; startTime: number; sources: Source[] };
				const w = window as unknown as { __shifts: string[] };
				w.__shifts = [];
				const name = (s: Source) =>
					`${s.node instanceof Element ? `${s.node.tagName}.${s.node.className}` : String(s.node)} y ${s.previousRect.y}->${s.currentRect.y}`;
				new PerformanceObserver((list) => {
					for (const e of list.getEntries() as unknown as Shift[])
						if (!e.hadRecentInput)
							w.__shifts.push(`${e.value} at ${Math.round(e.startTime)} ms: ${e.sources.map(name).join(', ')}`);
				}).observe({ type: 'layout-shift', buffered: true });
			});
			await ana.goto('/queue');
			const rows = ana.locator(SEL.queueRow);
			await expect(rows).toHaveCount(3);
			await ana.waitForTimeout(500);
			const shifts = await ana.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts);
			expect(shifts, `layout shifts at ${size.width}`).toEqual([]);

			const look = await rows.evaluateAll((els) =>
				els.map((el) => {
					const s = getComputedStyle(el);
					return [
						el.classList.contains('card'),
						s.backgroundImage,
						s.backgroundColor,
						s.borderTopWidth,
						s.borderBottomWidth
					];
				})
			);
			for (const row of look)
				expect(row, `a row at ${size.width}`).toEqual([false, 'none', 'rgba(0, 0, 0, 0)', '0px', '1px']);
		}

		// Touch: Ana's last row dragged above Maya's.
		const rows = ana.locator(SEL.queueRow);
		await expect.poll(() => titles(ana)).toEqual(['livin-on-a-prayer', 'bohemian-rhapsody', 'dont-stop-believin']);
		await rows.last().evaluate((el) => el.scrollIntoView({ block: 'center' }));
		const grip = (await rows.last().locator(SEL.queueGrip).boundingBox())!;
		const target = (await rows.nth(1).boundingBox())!;
		await touchDrag(ana, { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }, target.y + 4);
		await expect.poll(() => titles(ana)).toEqual(['livin-on-a-prayer', 'dont-stop-believin', 'bohemian-rhapsody']);

		// Keyboard: the same row back down with its grip's ArrowDown, and the grip keeps focus.
		// A row the server has not confirmed yet declines a nudge by design (QueueRow's `pending`): wait for the drag's ack.
		await expect(rows.nth(1).locator(SEL.queueGrip)).not.toHaveAttribute('aria-disabled', 'true');
		await rows.nth(1).locator(SEL.queueGrip).focus();
		await ana.keyboard.press('ArrowDown');
		await expect.poll(() => titles(ana)).toEqual(['livin-on-a-prayer', 'bohemian-rhapsody', 'dont-stop-believin']);
		await expect(rows.last().locator(SEL.queueGrip)).toBeFocused();
	} finally {
		await worker.stop();
	}
});

test('the empty queue: one filled primary, "Show the night" quiet, no icon tile or sub-line', async ({ world }) => {
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await openQueue(host);
	const night = host.getByTestId('show-night');
	await expect(night).toBeVisible();
	await expect(host.locator('.empty-slot [data-slot="empty-icon"]')).toHaveCount(0);
	// No sub-line: "Find a song" already says what to do.
	await expect(host.locator('.empty-slot [data-slot="empty-description"]')).toHaveCount(0);
	const fills = await host
		.locator('.empty-slot')
		.getByRole('link')
		.or(night)
		.evaluateAll((els) => els.map((el) => [el.textContent?.trim(), getComputedStyle(el).backgroundColor]));
	expect(fills.map(([name]) => name)).toEqual(['Find a song', 'Show the night']);
	expect(fills[0]![1]).not.toBe('rgba(0, 0, 0, 0)');
	expect(fills[1]![1]).toBe('rgba(0, 0, 0, 0)');
});
