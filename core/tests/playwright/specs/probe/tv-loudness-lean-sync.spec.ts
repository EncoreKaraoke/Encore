// THE TV'S LOUDNESS PULLDOWN, END TO END, ON A LEAN SYNC. `queue:sync` carries only the QUEUED songs' media
// plus `loudness: number[]`, the measured LUFS of every song the server holds (hub.ts#loudnessLevelsOf). The TV's
// library median — and so the master level `loudnessNormalizationGain` resolves — can only come from that array
// now, because the TV's catalog no longer holds the unqueued songs.
//
// So the subject is staged to make `e.loudness` the ONLY possible source: ten measured songs on the server (nine at
// -14 LUFS, one outlier at -2), and the outlier the ONLY song queued. If the TV derived the median from what the
// sync's `media` carries, it would see one measured song, fall below LOUDNESS_MEASURED_FLOOR (8) and play at unity.
//
// Expected: median -14, clamp N = 6 dB, so the outlier is pulled to -8: 10^((-14 + 6 - (-2)) / 20) = 10^(-0.3).
//
// WHERE THE LEVEL IS READ: TvPlayer applies `masterLevel` at two sites — the element's `.volume` on the native path
// and `masterGraph.setGain` once a transpose routes through WebAudio. This song has no guide mix and key 0, so no
// graph is built and `.volume` is the level the room hears.
//
// It reads element state, never audio: docs/E2E.md#proving-audio.
//
// GAP (ENC-TVC-090): the new TV's player (`stage/stageAudio.ts`) applies no loudness levelling, so this is fixme until
// it does. The room's `loudnessNormalization` is off by default and has no wire field since the shim went (#3542), so
// the PUT below is refused until the new TV levels and the switch gets its row. When the new TV levels, read its output gain here instead of the old TvPlayer's `.volume`. The lean sync's
// `loudness` went with the old wire (#2177), so the TV's library levels need a new source then, and its own check.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { processTrack, queueReadyTrack, readMaster, tapStage, type ReadyMedia } from './audio-probe-support';
import type { DemoTrack } from '../../world/seed';

const QUIET_LUFS = -14;
const OUTLIER_LUFS = -2;
const CLAMP_N_DB = 6;
const EXPECTED_GAIN = 10 ** ((QUIET_LUFS + CLAMP_N_DB - OUTLIER_LUFS) / 20); // ≈ 0.501

/** Single-token, collision-free titles: the local resolver builds an FTS5 prefix MATCH from the query, so each
 *  query must find exactly its own file (docs/E2E.md#the-demo-library). */
const QUIET = ['calma', 'calmb', 'calmc', 'calmd', 'calme', 'calmf', 'calmg', 'calmh', 'calmi'].map((t) => ({
	title: t,
	q: t
}));
const OUTLIER = { title: 'outlierzq', q: 'outlierzq' };

const LIBRARY: DemoTrack[] = [...QUIET, OUTLIER].map((t, i) => ({
	file: `${t.title}.wav`,
	seconds: 8,
	hz: [220 + i * 10]
}));

test.use({ demoLibrary: [LIBRARY, { scope: 'test' }] });

test.fixme('the TV pulls a loud outlier down against the library median carried on a lean sync', async ({ world }) => {
	// Ten processes plus a core boot: generous, but every wait below has its own deadline and message.
	test.setTimeout(180_000);
	await world.awaitDemoTrack('outlierzq');
	const phone = await world.openPhone('Level');
	await openBrowseFromHome(phone);

	await world.becomeHost(phone);
	const res = await phone.request.put(`${world.baseURL}/api/room/settings`, {
		data: { patch: { loudnessNormalization: true } }
	});
	expect(res.ok(), `PUT /api/room/settings answered ${res.status()}`).toBe(true);

	// Two workers, one at a time, because the fake worker reports ONE level for every stems job: the quiet nine
	// through the first, the outlier through the second. Processed, NOT queued — the subject is a library the
	// queue does not carry.
	const quietWorker = await startFakeWorker(world, { loudnessLufs: QUIET_LUFS });
	try {
		for (const track of QUIET) await processTrack(phone, world.baseURL, track);
	} finally {
		await quietWorker.stop();
	}
	const loudWorker = await startFakeWorker(world, { loudnessLufs: OUTLIER_LUFS, seconds: 30 });
	let outlier: ReadyMedia;
	try {
		outlier = await processTrack(phone, world.baseURL, OUTLIER);
	} finally {
		await loudWorker.stop();
	}

	const tv = await world.openTv();
	await tv.reload();
	await tv.locator(SEL.tvFrame).first().waitFor({ state: 'attached', timeout: 30_000 });
	await tapStage(tv);

	await queueReadyTrack(phone, OUTLIER);

	// THE CLAIM. Polled, because the level is applied by an effect after the slot mounts; the song is 30 s, so the
	// element is on stage for the whole window. The poll yields the VOLUME (null until the outlier's element is
	// up), so a failure prints the level the room actually got.
	await expect
		.poll(
			async () => {
				const m = await readMaster(tv);
				return m && m.src.includes(outlier.id) ? m.volume : null;
			},
			{
				timeout: 20_000,
				message:
					`the TV must play "${OUTLIER.title}" at ${EXPECTED_GAIN.toFixed(4)} (median ${QUIET_LUFS}, clamp ` +
					`${CLAMP_N_DB} dB). A volume of 1 means the TV had no library median — the sync's \`loudness\` never ` +
					`reached \`libraryLoudnessLevels\`.`
			}
		)
		.toBeCloseTo(EXPECTED_GAIN, 3);
});
