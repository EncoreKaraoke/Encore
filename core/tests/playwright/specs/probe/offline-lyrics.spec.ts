// #1221 / #1288: an align that completes ONCE with no lyrics and keeps why (an offline worker whose speech model isn't
// cached, or a transcript withheld as babble); a guest's cold song sheet offers no lyrics controls, and the admin's
// Song fix page (A-12) says why and takes a pasted sheet that aligns (#3544). SONGFIX_SHOTS=<dir> keeps the frames.
// See docs/SERVER.md#lyrics-fixes.
import type { Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { t } from '$lib/copy/en-admin';
import type { LyricsNote, Media } from '$lib/contract';

const w = t.admin.songFix.words;
const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1280, height: 800 };
const SHOTS = process.env.SONGFIX_SHOTS;
async function shot(page: Page, name: string) {
	if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

interface AuditBody {
	media: Media | null;
	lyricsNote?: string | null;
	processes?: { attempts: { jobType: string; outcome: string | null }[] }[];
}

const CASES: { note: LyricsNote | 'none'; title: string }[] = [
	{ note: 'asr-offline', title: 'offline without a speech model' },
	{ note: 'asr-babble', title: 'whisper heard babble' },
	{ note: 'none', title: 'no source had lyrics' }
];

for (const { note: lyricsNote, title } of CASES) {
	test(`${title}: one align, no lyrics, the reason kept; Song fix says why and a paste aligns`, async ({ world }) => {
		test.setTimeout(120_000);
		const worker = await startFakeWorker(world, { noLyricsNote: lyricsNote });
		try {
			const guest = await world.openPhone('Ana');
			await readySong(world, guest, 'caroline');
			const id = (await world.awaitDemoTrack('caroline')).id;

			const audit = async () => (await (await world.hostGet(`/api/audit/${id}`)).json()) as AuditBody;
			await expect.poll(async () => (await audit()).media?.lyricsStatus, { timeout: 30_000 }).toBe('ready');
			const first = await audit();
			const aligns = (first.processes ?? []).flatMap((p) => p.attempts).filter((a) => a.jobType === 'align');
			expect(
				aligns.map((a) => a.outcome),
				'one align, completed, never retried'
			).toEqual(['ready']);
			expect(first.lyricsNote ?? null).toBe(lyricsNote === 'none' ? null : lyricsNote);
			expect(first.media?.lyricsRef ?? null).toBeNull();

			// #3544: Song fix says why, and a pasted sheet is saved and aligns.
			const host = await world.openPhone('Host');
			await host.setViewportSize(PHONE);
			await world.becomeHost(host);
			await host.goto(`/admin/library/${id}`);
			await expect(host.locator('[data-part="why"]')).toHaveText(w.why[lyricsNote]);
			// No source to pick, so Timing points at the paste, not at "a source above".
			await expect(host.getByText(t.admin.songFix.noLyricsNoSource, { exact: true })).toBeVisible();
			const box = host.getByRole('textbox', { name: w.paste });
			await box.fill('  Sweet Caroline\n\nGood times never seemed so good  ');
			await shot(host, `${lyricsNote}-paste-p390`);
			await host.setViewportSize(WIDE);
			await shot(host, `${lyricsNote}-paste-w1280`);
			await host.setViewportSize(PHONE);
			const put = host.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith(`/${id}/lyrics`));
			await host.getByRole('button', { name: t.admin.songFix.save }).click();
			expect((await put).postDataJSON().lines).toEqual([
				{ index: 0, text: 'Sweet Caroline' },
				{ index: 1, text: 'Good times never seemed so good' }
			]);
			await expect.poll(async () => !!(await audit()).media?.lyricsRef, { timeout: 30_000 }).toBe(true);
			expect((await audit()).lyricsNote ?? null, 'the later align clears the reason').toBeNull();
			await host.reload();
			await expect(host.locator('[data-part="why"]')).toHaveCount(0);
			await expect(host.getByRole('textbox', { name: t.admin.songFix.words.line(2) })).toHaveValue(
				'Good times never seemed so good'
			);
		} finally {
			await worker.stop();
		}
	});

	// A guest can't change lyrics, so the guest's song sheet (G-10), opened cold, offers nothing.
	test(`${title}: the guest's cold song sheet offers no lyrics controls`, async ({ world }) => {
		const worker = await startFakeWorker(world, { noLyricsNote: lyricsNote });
		try {
			const guest = await world.openPhone('Ana');
			await readySong(world, guest, 'caroline');
			const id = (await world.awaitDemoTrack('caroline')).id;
			await guest.goto(`/song/${id}`);
			const sheet = guest.locator('[data-region="song-sheet"]');
			await expect(sheet).toBeVisible();
			await expect(sheet.getByRole('textbox')).toHaveCount(0);
		} finally {
			await worker.stop();
		}
	});
}
