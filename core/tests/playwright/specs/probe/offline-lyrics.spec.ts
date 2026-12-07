// #1221 / #1288: an align that completes ONCE with no lyrics and keeps why (an offline worker whose speech model isn't
// cached, or a transcript withheld as babble), and the admin's Song fix page (A-12) says the song has no lyrics. A
// guest's cold song sheet offering no lyrics controls is known-red against #3556 (the sheet sometimes doesn't open).
// A-12 saying WHY, and a paste that aligns, went with #3397's rebuild: known-red against #3544. See
// docs/SERVER.md#lyrics-fixes.
import { test, expect } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { t } from '$lib/copy/en-admin';
import type { LyricsNote, Media } from '$lib/contract';

interface AuditBody {
	media: Media | null;
	lyricsNote?: string | null;
	processes?: { attempts: { jobType: string; outcome: string | null }[] }[];
}

const CASES: { note: LyricsNote; title: string; says: string }[] = [
	{ note: 'asr-offline', title: 'offline without a speech model', says: 'The karaoke maker is offline' },
	{ note: 'asr-babble', title: 'whisper heard babble', says: "couldn't make out the words" }
];

for (const { note: lyricsNote, title, says } of CASES) {
	test(`${title}: one align, no lyrics, the reason kept, and Song fix says there are none`, async ({ world }) => {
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
			expect(first.lyricsNote).toBe(lyricsNote);
			expect(first.media?.lyricsRef ?? null).toBeNull();

			const host = await world.openPhone('Host');
			await world.becomeHost(host);
			await host.goto(`/admin/library/${id}`);
			await expect(host.locator('[data-part="words"] .note')).toHaveText(t.admin.songFix.noLyrics);
		} finally {
			await worker.stop();
		}
	});

	// A guest can't change lyrics, so the guest's song sheet (G-10), opened cold, offers nothing. #3556: a cold
	// `/song/<id>` sometimes opens no sheet at all.
	test.fixme(`${title}: the guest's cold song sheet offers no lyrics controls (#3556)`, async ({ world }) => {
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

	// #3544: A-12 says why (the note's sentence) and a pasted sheet aligns, as the old song page did.
	test.fixme(`${title}: Song fix says why ("${says}") and a paste still aligns (#3544)`, async () => {});
}
