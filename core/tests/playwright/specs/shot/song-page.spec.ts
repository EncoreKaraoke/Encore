// THE SONG PAGE (#1433), the host's view at 390 and 320, with timed words and with none. Evidence for the PR;
// `probe/song-page-flat.spec.ts` pins the look. `SONG_SHOTS_OUT=<dir>` writes the PNGs there.
import { test } from '../../world/fixtures';
import { hostOnSongPage } from '../../world/song-page';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

for (const lyrics of [true, false])
	for (const width of [390, 320])
		test(`song page, ${lyrics ? 'lyrics' : 'no lyrics'}, ${width}`, async ({ world }, testInfo) => {
			const out = process.env.SONG_SHOTS_OUT ?? testInfo.outputDir;
			mkdirSync(out, { recursive: true });
			const phone = await hostOnSongPage(world, lyrics, width);
			await phone.getByRole('heading', { name: 'Lyrics' }).waitFor();
			await phone.evaluate(() => document.fonts.ready.then(() => true));
			const path = join(out, `song-${lyrics ? 'lyrics' : 'none'}-${width}.png`);
			// The viewport, not the full page: the dock is fixed, so a full-page frame draws it mid-page.
			await phone.screenshot({ path, animations: 'disabled', caret: 'hide' });
			await testInfo.attach('frame.png', { path, contentType: 'image/png' });
		});
