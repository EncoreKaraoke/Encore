/*
 * P32 PR 2 (#1163): the host fixes the words on the phone. Edit words opens on the lines showing now, Save sends
 * them to be re-timed and the TV document changes; a refusal keeps the box and the edits; a guest gets no editor.
 * A laptop (--bp-lg) puts the Words beside the rest, with the timed lines beside the box.
 * `SHOT_DIR=<dir>` writes the page and the open editor at 390, 320 and 1280.
 */
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';

test.use({
	demoLibrary: [[...DEMO_LIBRARY, { file: 'lyric-fix-song.wav', seconds: 40, hz: [220, 330] }], { scope: 'test' }]
});

const audit = async (page: Page, id: string) => (await (await page.request.get(`/api/audit/${id}`)).json()).media;

async function documentLines(page: Page, ref: string): Promise<string[]> {
	const doc = await (await page.request.get(`/media/${ref}`)).json();
	return (doc.lines as { text: string }[]).map((l) => l.text.trim()).filter(Boolean);
}

test('P32 · the host edits a line in place, Save re-times it, and a refusal keeps the edits', async ({ world }) => {
	test.setTimeout(120_000);
	await startFakeWorker(world, { seconds: 40 });
	const host = await world.openPhone('P32Words');
	await world.becomeHost(host);
	const track = await world.awaitDemoTrack('lyric-fix');
	expect((await host.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect.poll(async () => (await audit(host, track.id))?.lyricsRef ?? null, { timeout: 60_000 }).not.toBeNull();
	const before = await audit(host, track.id);
	const auto = await documentLines(host, before.lyricsRef);
	expect(auto.length).toBeGreaterThan(1);

	const shoot = async (name: string) => {
		for (const width of [390, 320, 1280]) {
			await host.setViewportSize({ width, height: width > 400 ? 800 : 844 });
			if (process.env.SHOT_DIR) await host.screenshot({ path: `${process.env.SHOT_DIR}/song-${name}-${width}.png` });
		}
		await host.setViewportSize({ width: 390, height: 844 });
	};
	await host.goto(`/song/${track.id}`);
	const lyrics = host.getByRole('button', { name: 'Lyrics' });
	await expect(lyrics).toBeVisible();
	await shoot('page');
	const box = host.getByRole('textbox', { name: 'Words, one line per row' });
	// A failed read of the words opens no box: an empty one saved would replace every line.
	// Stubbed in the page: the service worker fetches `/media/*` itself, where `page.route` never sees it.
	const failRead = (on: boolean) =>
		host.evaluate(
			([ref, on]) => {
				const w = window as unknown as { realFetch?: typeof fetch };
				w.realFetch ??= window.fetch;
				const real = w.realFetch;
				window.fetch = on
					? (((input: RequestInfo | URL, init?: RequestInit) =>
							String(input).endsWith(`/media/${ref}`)
								? Promise.resolve(new Response('', { status: 500 }))
								: real(input, init)) as typeof fetch)
					: real;
			},
			[before.lyricsRef, on] as const
		);
	await failRead(true);
	await host.getByRole('button', { name: 'Edit words' }).click();
	await expect(host.getByText("Couldn't load the words")).toBeVisible();
	await expect(box).toHaveCount(0);
	await failRead(false);
	await host.getByRole('button', { name: 'Edit words' }).click();
	await expect(box).toHaveValue(auto.join('\n'));
	await expect(box).toBeFocused();
	await expect(host.getByText("Couldn't load the words")).toBeHidden({ timeout: 8_000 });
	await shoot('words-open');

	// The phone keeps one column and no preview; a laptop puts the Words beside the rest, the timed lines beside the box.
	const preview = host.getByRole('list', { name: 'Timed lines' });
	await expect(preview).toBeHidden();
	await host.setViewportSize({ width: 1280, height: 800 });
	await expect(preview.getByRole('listitem')).toHaveCount(auto.length);
	await expect(preview.getByRole('listitem').first()).toContainText(/^\d+:\d\d/);
	const [l, b, p] = [await lyrics.boundingBox(), await box.boundingBox(), await preview.boundingBox()];
	expect(b!.x, 'the box sits right of the Lyrics column').toBeGreaterThan(l!.x + l!.width);
	expect(p!.x, 'the timed lines sit right of the box').toBeGreaterThanOrEqual(b!.x + b!.width);
	expect(Math.abs(p!.y - b!.y), 'the box and the timed lines start level').toBeLessThan(1);
	// Each timed line sits level with its row in the box: the first at the box's text top, one box line apart.
	const rows = await box.evaluate(
		(el, list) => {
			const s = getComputedStyle(el);
			const items = [...list!.querySelectorAll('li')].map((li) => li.getBoundingClientRect());
			return {
				textTop: el.getBoundingClientRect().top + parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop),
				line: parseFloat(s.lineHeight),
				tops: items.slice(0, 3).map((r) => r.top),
				heights: items.slice(0, 3).map((r) => r.height)
			};
		},
		await preview.elementHandle()
	);
	expect(Math.abs(rows.tops[0]! - rows.textTop), 'the first timed line is level with the box text').toBeLessThan(1);
	expect(rows.heights, 'one box line per timed line').toEqual([rows.line, rows.line, rows.line]);
	await host.setViewportSize({ width: 390, height: 844 });

	// A refusal keeps the box open with the edits in it.
	const fixed = ['fixed first line', ...auto.slice(1)];
	await box.fill(fixed.join('\n'));
	const stale = { ok: false, code: 'stale', retryable: false, detail: { reason: 'stale', message: 'stale' } };
	await host.route('**/api/admin/library/*/lyrics', (r) => r.fulfill({ status: 409, json: stale }));
	// D-46's save reads the shown lines first, so the refused PUT is a beat after the click: wait for it.
	const refused = host.waitForResponse((r) => r.url().endsWith('/lyrics') && r.request().method() === 'PUT');
	await host.getByRole('button', { name: 'Save' }).click();
	await refused;
	await expect(box).toHaveValue(fixed.join('\n'));
	await host.unroute('**/api/admin/library/*/lyrics');

	// Saved: the box closes, the rev moves, and the re-timed document carries the fixed line.
	await host.getByRole('button', { name: 'Save' }).click();
	await expect(box).toHaveCount(0);
	await expect(host.getByRole('button', { name: 'Edit words' })).toBeFocused();
	await expect
		.poll(
			async () => {
				const m = await audit(host, track.id);
				return m.lyricsEditRev > (before.lyricsEditRev ?? 0) && m.lyricsRef !== before.lyricsRef
					? (await documentLines(host, m.lyricsRef))[0]
					: null;
			},
			{ timeout: 30_000 }
		)
		.toBe('fixed first line');

	// Opening again starts from the fixed words.
	await host.getByRole('button', { name: 'Edit words' }).click();
	await expect(box).toHaveValue(fixed.join('\n'));
});

test('P32 · a guest gets no words editor', async ({ world }) => {
	test.setTimeout(90_000);
	await startFakeWorker(world, { seconds: 40 });
	const host = await world.openPhone('P32Host');
	await world.becomeHost(host);
	const track = await world.awaitDemoTrack('lyric-fix');
	expect((await host.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect.poll(async () => (await audit(host, track.id))?.lyricsRef ?? null, { timeout: 60_000 }).not.toBeNull();
	const guest = await world.openPhone('P32Guest');
	await guest.goto(`/song/${track.id}`);
	await expect(guest.getByRole('heading', { level: 1 })).not.toHaveText('Song');
	await expect(guest.getByRole('button', { name: 'Edit words' })).toHaveCount(0);

	// With no Words, a laptop keeps the one centred prose column: no 20rem column and an empty right side.
	await guest.setViewportSize({ width: 1280, height: 800 });
	const facts = await guest.getByRole('region', { name: 'Song details' }).boundingBox();
	const prose = await guest.evaluate(() =>
		parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--measure-prose'))
	);
	expect(facts!.width, 'the facts keep the prose measure, less the page padding').toBeGreaterThan(prose - 40);
	expect(Math.abs(facts!.x + facts!.width / 2 - 640), 'the column is centred').toBeLessThan(2);
	if (process.env.SHOT_DIR) await guest.screenshot({ path: `${process.env.SHOT_DIR}/song-guest-1280.png` });
});
