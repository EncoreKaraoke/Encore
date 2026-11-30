// Your songs, Songs' third chip (proposal 36, PR 2; a chip since #1475): a song you sang comes back in the key you
// finished it in, one + queues it in that key, a saved song is there too, a guest sees the Keep me line, someone new
// sees the empty line, and Songs moves nothing on a cold load. A deleted save stays as "Needs making" with a Find key,
// and its heart removes it (PR 3).
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { backToSongs, openQueue, pickShelf, readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import type { Page } from '@playwright/test';

const NONE = 'Songs you sing land here.';

/** Songs, on its Your songs chip. */
async function yours(phone: Page): Promise<void> {
	await phone.goto('/');
	await pickShelf(phone, 'Your songs');
}

/** The /queue Key label as the server broadcast it: "Key", or "Key · −2". */
async function keyLabel(phone: Page): Promise<string> {
	return ((await phone.locator(SEL.keyLabel).first().textContent()) ?? '').trim();
}

/** Two semitones down on the song you are singing, each press waiting for the server's echo. */
async function twoKeysDown(phone: Page): Promise<void> {
	await openQueue(phone);
	for (const want of [/[−-]1/, /[−-]2/]) {
		await phone.locator(SEL.keyBtn).first().click();
		await expect.poll(() => keyLabel(phone), { timeout: 5_000 }).toMatch(want);
	}
}

type Song = { mediaId: string | null; title: string; sung: number; keyShift: number | null; media: unknown };
async function mySongs(phone: Page): Promise<Song[]> {
	return ((await phone.request.get('/api/me/songs').then((r) => r.json())) as { songs: Song[] }).songs;
}

/** Layout shifts from navigation start until the list (or its absence) has settled. */
async function coldLoadShift(phone: Page): Promise<number> {
	await phone.addInitScript(() => {
		const w = window as unknown as { __cls: number };
		w.__cls = 0;
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
				if (!e.hadRecentInput) w.__cls += e.value;
		}).observe({ type: 'layout-shift', buffered: true });
	});
	await phone.goto('/');
	await phone.locator(SEL.libraryReady).first().waitFor();
	await phone.waitForTimeout(500);
	return phone.evaluate(() => (window as unknown as { __cls: number }).__cls);
}

/** The playing entry's id, once the server has one. */
async function playingEntry(baseURL: string): Promise<string> {
	let id: string | null = null;
	await expect
		.poll(async () => (id = (await serverPlayback(baseURL)).state.currentEntryId as string | null), { timeout: 30_000 })
		.toBeTruthy();
	return id!;
}

test('a sung song comes back in its key, one + queues it there, and a saved song sits beside it', async ({ world }) => {
	test.setTimeout(240_000);
	// A guide mix, so the turn can finish with a guide on and the row can carry it back.
	const worker = await startFakeWorker(world, { guideMix: true });
	try {
		await world.openTv();
		const theo = await world.openPhone('Theo');
		const caroline = await readySong(world, theo, 'caroline');
		// Nothing yet: one short line.
		await yours(theo);
		await expect(theo.getByText(NONE)).toBeVisible();

		await singOnce(theo, 'caroline');
		await twoKeysDown(theo);
		// Theo's own socket, so the guide is the singer's: low (0.3) for the rest of the turn.
		await sendPlayerCommand(theo, { cmd: 'guide', level: 0.3, entryId: await playingEntry(world.baseURL) });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.guideLevel).toBe(0.3);
		// Back on Songs while the 8 s fixture plays out: the list arrives when the turn ends, with no reload (T1).
		await backToSongs(theo);
		// The search that queued it comes back with its results (#1259), and the chips wait for an empty box.
		await expect(theo.locator(SEL.shelfChip)).toHaveCount(0);
		await theo.getByRole('button', { name: 'Clear the search' }).click();
		await pickShelf(theo, 'Your songs');
		// Chips (#1468): "−2" said as "2 keys down", a mic with "Low" said as "guide low"; once sung needs no chip.
		await expect(theo.locator(SEL.songRow, { hasText: caroline })).toContainText('−22 keys down', {
			timeout: 60_000
		});
		await expect(theo.locator(SEL.songRow, { hasText: caroline })).toContainText('Lowguide low');
		expect((await mySongs(theo)).find((s) => s.sung > 0)?.keyShift).toBe(-2);

		const prayer = await world.awaitDemoTrack('prayer');
		expect((await theo.request.put(`/api/me/songs/${prayer.id}`)).ok()).toBe(true);

		// /queue also remembered −2 on this phone; forget it, as a kept person's other phone would never have had it, so
		// the key below can only come from the server's record of the finished turn.
		await theo.evaluate(() => localStorage.clear());
		await yours(theo);
		const sung = theo.locator(SEL.songRow, { hasText: caroline });
		await expect(sung).toContainText('−22 keys down');
		await expect(sung).toContainText('Lowguide low');
		await expect(
			theo.locator(SEL.songRow, { hasText: prayer.title }).getByRole('button', { name: /^Saved: remove / })
		).toHaveAttribute('aria-pressed', 'true');
		// A guest who has sung can keep themselves, and the list says where it lives.
		await expect(theo.getByRole('link', { name: 'Keep Theo' })).toHaveAttribute('href', '/settings/you');

		// Someone else's phone shows none of it.
		const ana = await world.openPhone('Ana');
		await yours(ana);
		await expect(ana.getByText(NONE)).toBeVisible();
		await expect(ana.getByText(caroline)).toHaveCount(0);

		// One + and the turn starts in the key and guide Theo finished it in, as the server broadcasts them back.
		await sung.locator(SEL.addAction).click();
		// Paused once it starts, so the 8 s turn cannot end before both phones have read it.
		await playingEntry(world.baseURL);
		await sendPlayerCommand(theo, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
		await openQueue(theo);
		await expect.poll(() => keyLabel(theo), { timeout: 30_000 }).toMatch(/[−-]2/);
		// The room took the preset; no phone but the singer's shows it since #1475.
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift).toBe(-2);

		// Songs' cold load (the Ready shelf, lazily loaded) moves nothing at either width.
		for (const size of [
			{ width: 390, height: 844 },
			{ width: 320, height: 568 }
		]) {
			const page = await theo.context().newPage();
			await page.setViewportSize(size);
			expect(await coldLoadShift(page), `CLS on a cold load at ${size.width}`).toBe(0);
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `nothing past the right edge at ${size.width}`).toBeLessThanOrEqual(0);
			await page.close();
		}

		// The host deletes the saved song (made now, so it can be deleted) while it is on Theo's list: his + is refused,
		// said once, and the save stays as "Needs making" with a key that searches for it (proposal 36, PR 3).
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		await readySong(world, host, 'prayer');
		await yours(theo);
		const saved = theo.locator(SEL.songRow, { hasText: prayer.title });
		await expect(saved.locator(SEL.addAction)).toBeVisible();
		const deleted = await host.request.post('/api/library/manage/delete', { data: { mediaId: prayer.id } });
		expect(deleted.status(), await deleted.text()).toBe(200);
		await saved.locator(SEL.addAction).click();
		await expect(
			theo.locator('[data-sonner-toast]', { hasText: "That song isn't in the library any more." })
		).toBeVisible();
		await expect(saved).toContainText('Needs making');
		await expect(saved.locator(SEL.addAction)).toHaveCount(0);
		// Inside the Undo window the server already leaves its song out, so a return to Songs shows the same row.
		expect((await mySongs(theo)).find((s) => s.mediaId === prayer.id)).toMatchObject({ media: null });
		await yours(theo);
		await expect(theo.locator(SEL.songRow, { hasText: caroline })).toBeVisible();
		await expect(saved).toContainText('Needs making');
		// Find puts the song in the box.
		await saved.getByRole('button', { name: `Find ${prayer.title}` }).click();
		await expect(theo.getByRole('textbox', { name: 'Search a song or artist' })).toHaveValue(new RegExp(prayer.title));
		// The heart removes the save, and the row goes with it; Caroline, sung, stays.
		await theo.getByRole('button', { name: 'Clear the search' }).click();
		await pickShelf(theo, 'Your songs');
		await saved.getByRole('button', { name: `Saved: remove ${prayer.title} from your songs` }).click();
		await expect(saved).toHaveCount(0);
		await expect(theo.locator(SEL.songRow, { hasText: caroline })).toBeVisible();
		expect((await mySongs(theo)).some((s) => s.title === prayer.title)).toBe(false);
	} finally {
		await worker.stop();
	}
});
