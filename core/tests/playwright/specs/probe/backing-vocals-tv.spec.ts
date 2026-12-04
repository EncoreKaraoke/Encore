/*
 * BACKING VOCALS ON THE REAL TV PAGE (proposal 48, PR 2). The song plays on /tv from a document the worker labelled:
 * the lead line's bracketed aside is smaller and dimmer and still lit when sung, and the echo line, current, is never
 * the big line. The labels are written into the stored document as `parts.labelled` would (the fake worker does not
 * label). `BACKING_SHOTS=<dir>` writes both moments at 1920 and 1280.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { sendPlayerCommand } from './audio-probe-support';
import type { Page } from '@playwright/test';

const SHOTS = process.env.BACKING_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

test.use({
	demoLibrary: [[...DEMO_LIBRARY, { file: 'lyric-fix-song.wav', seconds: 40, hz: [220, 330] }], { scope: 'test' }]
});

const LINES = Array.from({ length: 30 }, (_, i) => ({
	text: ['We were running out of time', 'Hold me (hold me) through the night', '(Through the night)'][i % 3]!
}));
type Word = { word: string; start: number; end: number; aside?: true };
type Line = { text: string; start: number; end: number; words?: Word[]; echo?: true };

const audit = async (page: Page, id: string) => (await (await page.request.get(`/api/audit/${id}`)).json()).media;

/** The labels `parts.labelled` writes: `echo` on a line of only bracketed groups, `aside` on a mid-line group. */
function label(doc: { lines: Line[] }): void {
	for (const line of doc.lines) {
		if (/^\s*(\([^()]*\)\s*)+$/.test(line.text)) {
			line.echo = true;
			continue;
		}
		let inside = false;
		for (const [k, w] of (line.words ?? []).entries()) {
			if (k > 0 && w.word.startsWith('(')) inside = true;
			if (inside) w.aside = true;
			if (w.word.endsWith(')')) inside = false;
		}
	}
}

async function stage(world: World) {
	await startFakeWorker(world, { seconds: 40 });
	const phone = await world.openPhone('P48Host');
	await world.becomeHost(phone);
	const track = await world.awaitDemoTrack('lyric-fix');
	expect((await phone.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect.poll(async () => (await audit(phone, track.id))?.lyricsRef ?? null, { timeout: 60_000 }).not.toBeNull();
	const auto = (await audit(phone, track.id)).lyricsRef;
	const rev = (await audit(phone, track.id)).lyricsEditRev ?? 0;
	const pasted = await phone.request.post('/api/admin/library/lyrics-edit', {
		data: { mediaId: track.id, rev, lines: LINES }
	});
	expect(pasted.status(), await pasted.text()).toBe(200);
	await expect.poll(async () => (await audit(phone, track.id)).lyricsRef, { timeout: 30_000 }).not.toBe(auto);
	const ref: string = (await audit(phone, track.id)).lyricsRef;
	const file = join(world.mediaDir, ref);
	const doc = JSON.parse(readFileSync(file, 'utf8')) as { lines: Line[] };
	label(doc);
	writeFileSync(file, JSON.stringify(doc));
	await phone.request.put('/api/room/settings', { data: { patch: { lyricsHighlight: 'word', lyricsLeadMs: 0 } } });
	await queueReady(phone, track.title);
	const tv = await world.openTv();
	await tv.locator(SEL.tvConnected).waitFor({ state: 'attached' });
	await tv.mouse.click(960, 540);
	await tv.locator('.lyrics .row.current').first().waitFor({ timeout: 30_000 });
	await sendPlayerCommand(phone, { cmd: 'pause' });
	const later = doc.lines.filter((l) => l.start > 4);
	return { phone, tv, lead: later.find((l) => l.words?.some((w) => w.aside))!, echo: later.find((l) => l.echo)! };
}

/** Seek away first: the TV skips a seek of under 1.5 s from where it stands (p4-transport). */
async function seek(phone: Page, sec: number) {
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: Math.max(0, sec - 4) });
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: sec });
}

test('P48 · on /tv the sung aside is lit, smaller and dimmer, and a current echo row is never the big line', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { phone, tv, lead, echo } = await stage(world);
	const aside = lead.words!.find((w) => w.aside)!;
	for (const [width, height] of [
		[1920, 1080],
		[1280, 720]
	] as const) {
		await tv.setViewportSize({ width, height });
		await seek(phone, (aside.start + aside.end) / 2);
		const lit = tv.locator('.lyrics .row.current .word.active');
		await expect(lit).toHaveClass(/\baside\b/, { timeout: 10_000 });
		const sizes = await tv
			.locator('.lyrics .row.current .word')
			.evaluateAll((els) =>
				els.map((e) => ({ aside: e.classList.contains('aside'), size: parseFloat(getComputedStyle(e).fontSize) }))
			);
		const big = sizes.find((s) => !s.aside)!.size;
		for (const s of sizes.filter((x) => x.aside)) expect(s.size / big).toBeCloseTo(0.78, 2);
		if (SHOTS) await tv.screenshot({ path: join(SHOTS, `tv-backing-aside-${width}.png`) });

		await seek(phone, (echo.start + echo.end) / 2);
		const row = tv.locator('.lyrics .row.current');
		await expect(row).toHaveClass(/\becho\b/, { timeout: 10_000 });
		const ratio = await tv.evaluate(() => {
			const now = document.querySelector('.lyrics .row.current')!;
			const other = document.querySelector('.lyrics .row:not(.echo):not(.current)')!;
			return parseFloat(getComputedStyle(now).fontSize) / parseFloat(getComputedStyle(other).fontSize);
		});
		expect(ratio).toBeCloseTo(0.78, 2);
		if (SHOTS) await tv.screenshot({ path: join(SHOTS, `tv-backing-echo-${width}.png`) });
	}

	// Line mode keeps plain text as today: the echo row is the current line at full size and full opacity.
	await phone.request.put('/api/room/settings', { data: { patch: { lyricsHighlight: 'line' } } });
	await expect(tv.locator('.lyrics.hl-line')).toBeVisible({ timeout: 10_000 });
	await seek(phone, (echo.start + echo.end) / 2);
	const row = tv.locator('.lyrics .row.current');
	await expect(row).toContainText('(Through the night)', { timeout: 10_000 });
	await expect(row).not.toHaveClass(/\becho\b/);
	const plain = await tv.evaluate(() => {
		const now = document.querySelector('.lyrics .row.current')!;
		const other = document.querySelector('.lyrics .row:not(.current)')!;
		const s = getComputedStyle(now);
		return { ratio: parseFloat(s.fontSize) / parseFloat(getComputedStyle(other).fontSize), opacity: s.opacity };
	});
	expect(plain).toEqual({ ratio: 1, opacity: '1' });
});
