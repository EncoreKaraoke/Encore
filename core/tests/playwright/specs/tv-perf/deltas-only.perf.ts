// 04 §11 TV-61: after the first load the TV applies deltas only. `JSON.parse` is wrapped before the page's own code;
// over 60 s of a song with live traffic no parsed payload is a full snapshot, and the bytes parsed stay under 64 KB.
// The check is proved first on a fixture page that parses a snapshot and too many bytes.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvFixture } from '../../world/tv-fixture-page';
import { openTvRoom } from '../../world/tv-room';
import { songWav } from '../../world/audio';
import { TV_RATES } from '../../world/tv';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
/** TV-61's most bytes parsed after the first paint, over the 60 s. */
const MAX_BYTES = 64 * 1024;

interface Parses {
	from: number;
	bytes: number;
	snapshots: number;
	count: number;
}

/** Before the page's code: counts every `JSON.parse` from `__parses.from` on, its bytes, and the full snapshots. */
function countParses() {
	const P: Parses = { from: Infinity, bytes: 0, snapshots: 0, count: 0 };
	(window as unknown as { __parses: Parses }).__parses = P;
	const parse = JSON.parse;
	const utf8 = new TextEncoder();
	JSON.parse = function (text: string, reviver?: Parameters<typeof parse>[1]) {
		const v = parse.call(this, text, reviver);
		if (performance.now() >= P.from && typeof text === 'string') {
			P.count++;
			// Bytes as the socket carried them (UTF-8), not UTF-16 code units: a name or a cheer may not be ASCII.
			P.bytes += utf8.encode(text).length;
			// A full snapshot, as the socket frames one (`{"t":"snapshot", room, epoch, rev}`) or bare.
			if (v && typeof v === 'object' && (v.t === 'snapshot' || ('room' in v && 'epoch' in v))) P.snapshots++;
		}
		return v;
	};
}

const startParses = (page: Page) =>
	page.evaluate(() => void ((window as unknown as { __parses: Parses }).__parses.from = performance.now()));

async function parseFailures(page: Page): Promise<{ count: number; failures: string[] }> {
	const P = await page.evaluate(() => (window as unknown as { __parses: Parses }).__parses);
	const failures: string[] = [];
	if (P.snapshots) failures.push(`TV-61: ${P.snapshots} full snapshots parsed after the first load`);
	if (P.bytes >= MAX_BYTES) failures.push(`TV-61: ${P.bytes} bytes parsed, over ${MAX_BYTES}`);
	return { count: P.count, failures };
}

test('TV-61 check: small deltas pass; a parsed snapshot and 64 KB of payloads fail', async ({ page }) => {
	await page.addInitScript(countParses);
	await openTvFixture(page, '<p>Stage</p>');
	await startParses(page);
	await page.evaluate(() => {
		for (let i = 0; i < 20; i++) JSON.parse(JSON.stringify({ t: 'delta', rev: i, d: [{ type: 'cheers', n: i }] }));
	});
	expect(await parseFailures(page)).toEqual({ count: 20, failures: [] });

	await page.evaluate(() => {
		JSON.parse(JSON.stringify({ t: 'snapshot', epoch: 'e', rev: 1, room: {} }));
		JSON.parse(JSON.stringify({ blob: 'x'.repeat(64 * 1024) }));
	});
	expect((await parseFailures(page)).failures).toEqual([
		'TV-61: 1 full snapshots parsed after the first load',
		expect.stringMatching(/^TV-61: \d+ bytes parsed, over 65536$/)
	]);
});

for (const rate of TV_RATES)
	test(`TV-61: over 60 s of theo at ${rate}× CPU with a cheer wave every second, the TV parses deltas only, under 64 KB`, async ({
		browser,
		world
	}) => {
		test.setTimeout(120_000);
		// The door's 8 newest bursts every second: live traffic on the feed.
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: { reactions: '30' },
			init: countParses,
			wav: songWav()
		});
		try {
			await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
			// From here: the harness's own fixture load (a new epoch, which may send a snapshot) is behind us.
			const cdp = await tv.ctx.newCDPSession(tv.page);
			await cdp.send('Emulation.setCPUThrottlingRate', { rate });
			await startParses(tv.page);
			await tv.page.waitForTimeout(60_000);
			const { count, failures } = await parseFailures(tv.page);
			expect(failures).toEqual([]);
			// The cheers delta comes every second, and the client parses each: the hook saw the feed.
			expect(count, 'JSON.parse calls seen').toBeGreaterThanOrEqual(40);
		} finally {
			await tv.close();
		}
	});
