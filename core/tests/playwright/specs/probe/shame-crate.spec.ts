// G-06-AT-20, AT-21 (D-49, G-08): an Add on a banned song in a real crate, on a real build, previewed (DL-BLD-58).
// One `line.add`, refused `song_banned`: the popup, focus on Pick something else, no toast and no tick; Esc returns
// focus to that Add, and the crate still lists the song. Nothing reaches another phone.
import { test, expect } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { DEMO_LIBRARY } from '../../world/seed';
import { en } from '$lib/copy/en';

/** The built-in ban needs Neil Diamond as the artist, which the `Artist - Title.wav` name gives; the demo files have
 *  none, and a song with no artist can't be banned (D-49: both sides of the key). */
const BANNED = 'Sweet Caroline';
const SONGS = [BANNED, 'prayer', 'bohemian'];

test.use({
	coreEnv: { ENCORE_PREVIEW_UI: '1' },
	demoLibrary: [
		[...DEMO_LIBRARY, { file: `Neil Diamond - ${BANNED}.wav`, seconds: 8, hz: [246.94, 311.13, 369.99] }],
		{ scope: 'test' }
	]
});

test('G-06-AT-20, AT-21: Add on a banned song in a crate is the popup, no toast, no tick; nobody else hears', async ({
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	try {
		const alex = await world.openPhone('Alex');
		for (const q of SONGS) await readySong(world, alex, q);
		const made = (await alex.request.post('/api/room/crates', { data: { name: 'Belters' } }).then((r) => r.json())) as {
			data: { id: string };
		};
		const tracks = await Promise.all(SONGS.map((q) => world.awaitDemoTrack(q)));
		const put = { op: 'add-many', songIds: tracks.map((t) => t.id) };
		expect((await alex.request.put(`/api/room/crates/${made.data.id}/items`, { data: put })).ok()).toBe(true);
		const sam = await world.openPhone('Sam');
		const bo = await world.openPhone('Bo');
		// Socket spies before each page opens its socket, so every frame either way is seen.
		const boFrames: string[] = [];
		let boSockets = 0;
		bo.on('websocket', (ws) => {
			boSockets++;
			ws.on('framereceived', (f) => void boFrames.push(String(f.payload)));
		});
		await bo.goto('/search');
		const sent: string[] = [];
		const heard: string[] = [];
		sam.on('websocket', (ws) => {
			ws.on('framesent', (f) => void sent.push(String(f.payload)));
			ws.on('framereceived', (f) => void heard.push(String(f.payload)));
		});
		await sam.setViewportSize({ width: 390, height: 844 });
		await sam.goto(`/crates/${made.data.id}`);
		const rows = sam.locator('[data-region="browse-list"] [data-song-card="row"]');
		await expect(rows).toHaveCount(3, { timeout: 15_000 });
		const row = rows.filter({ hasText: BANNED });
		const add = row.getByRole('button', { name: /^Add / });
		await add.focus();
		await add.press('Enter');

		const popup = sam.getByRole('alertdialog');
		await expect(popup).toBeVisible({ timeout: 10_000 });
		await expect(popup.getByRole('button', { name: en.shame.pick })).toBeFocused();
		await expect(popup).toHaveAccessibleName(en.shame.builtin.headline);
		await expect(popup).toHaveAccessibleDescription(en.shame.body(BANNED));
		await expect(popup.getByText(en.shame.builtin.gag)).toBeVisible();
		await expect(sam.locator('[data-sonner-toast]')).toHaveCount(0);
		expect(sent.filter((f) => f.includes('"line.add"'))).toHaveLength(1);
		await sam.keyboard.press('Escape');
		await expect(popup).toHaveCount(0);
		await expect(add).toBeFocused();
		await expect(rows).toHaveCount(3);
		// The spies work: Sam's own socket got the reject, and Bo's socket was open the whole time.
		expect(heard.some((f) => f.includes('song_banned'))).toBe(true);
		expect(boSockets).toBeGreaterThan(0);
		expect(boFrames.length).toBeGreaterThan(0);
		expect(
			boFrames.some((f) => /banned|song_banned/.test(f)),
			'another phone hears nothing of it'
		).toBe(false);
	} finally {
		await worker.stop();
	}
});
