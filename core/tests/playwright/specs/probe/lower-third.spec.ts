// Does the wall name the RIGHT singer once the second song is actually playing? Anchored on the AUDIBLE
// element's src — unpaused and advancing — and NOT on the screen alone: T-03's intro for song 2 comes up between
// the songs, so a name read off any screen could be song 2's while song 1 is still the one heard.
//
// The new TV names the singer in T-04's top band (stage/TopBand.svelte) and plays every song through one detached
// element, read from `world/media.ts`'s record (`openTv()` installs it).
//
// ONE test, three assertions: all three read the same sampled series, and a second pass would be a second
// handover with its own timing.
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import type { Page } from '@playwright/test';

/** T-04's header (#6054): the singer's chip and the song's title. */
const BAND_NAME = `${SEL.tvStage} header.band .chip .name`;
const BAND_SONG = `${SEL.tvStage} header.band [data-song-meta] .ti`;

/** The old probe's own cadence, and it is load-bearing: the wall is repainted off a socket frame, so a
 *  sparser series can straddle the handover and attribute song 1's name to song 2. */
const SAMPLE_MS = 250;
/** How long the SECOND src must stay audible before its name is judged — the wall's repaint is a frame
 *  behind the audio, and the old probe bought this by sampling the whole 22.5s window. */
const SETTLE_SAMPLES = 6;
const SAMPLE_DEADLINE_MS = 30_000;

interface SongRow {
	id: string;
	title: string;
	source: string;
	instrumentalRef?: string | null;
	stemStatus?: string;
}
interface SearchBody {
	ready: SongRow[];
	processing: SongRow[];
	results: SongRow[];
}

/**
 * Process one local library song and resolve when it is READY with an instrumental to play.
 *
 * `awaitDemoTrack` first, because the library scan is a detached boot pass: the index is empty for seconds after
 * `/health` answers, and a search landing in that window cannot tell "early" from "broken". The process request
 * rides the PAGE's request context so it carries that phone's singer cookie — `/api/process` refuses an
 * anonymous caller, and a fetch from the test process would be a different session.
 */
async function processToReady(world: World, page: Page, query: string): Promise<SongRow> {
	const track = await world.awaitDemoTrack(query);
	const res = await page.request.post('/api/process', { data: { mediaId: track.id } });
	if (!res.ok()) throw new Error(`/api/process refused "${query}": ${res.status()} ${await res.text()}`);
	await expect
		.poll(
			async () => {
				const body = (await page.request
					.get(`/api/search?q=${encodeURIComponent(query)}`)
					.then((r) => r.json())) as SearchBody;
				return body.ready.some((r) => r.id === track.id && !!r.instrumentalRef);
			},
			{ timeout: 60_000, message: `"${track.title}" never reached ready with an instrumental ref` }
		)
		.toBe(true);
	return track;
}

interface AudibleSample {
	src: string;
	t: number | null;
	name: string;
	song: string;
	mounted: number;
}

/** One reading of what is AUDIBLE and what the wall says about it, in one round trip so the two cannot
 *  describe different moments. */
async function sampleAudible(tv: Page): Promise<AudibleSample> {
	return tv.evaluate(
		({ nowName, nowSong }) => {
			const els = [...((window as unknown as { __encMedia?: Set<HTMLMediaElement> }).__encMedia ?? [])];
			// "Audible" means not paused AND currentTime moving.
			const live = els.find((e) => !e.paused && e.currentTime > 0.05) ?? null;
			return {
				src: live ? live.currentSrc || live.src : '',
				t: live ? live.currentTime : null,
				name: (document.querySelector(nowName)?.textContent ?? '').trim(),
				song: (document.querySelector(nowSong)?.textContent ?? '').trim(),
				mounted: els.length
			};
		},
		{ nowName: BAND_NAME, nowSong: BAND_SONG }
	);
}

interface Transition extends AudibleSample {
	at: number;
	/** The name still on the wall at the LAST sample this src was audible — what the wall settled on, not
	 *  what it happened to say in the frame the src changed. */
	lastName?: string;
	samples: number;
}

test('the wall names the singer of whichever src is actually audible', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const a = await world.openPhone('LT-A');
		const b = await world.openPhone('LT-B');
		// #6054: in a song's last 20 s the header is Get ready, naming who sings NEXT. These songs are all last 20 s,
		// so D-44 `next: off` keeps the header on the audible singer.
		const off = await a.request.put('/api/room/settings', { data: { patch: { tvOnScreen: { next: 'off' } } } });
		expect(off.status(), 'PUT /api/room/settings next off').toBe(200);

		// Both processed before either is queued, so the rotation order is the order they were ADDED and not
		// the order two processes happened to finish in.
		await processToReady(world, a, 'caroline');
		await processToReady(world, a, 'believin');
		await queueReady(a, 'caroline');
		await queueReady(b, 'believin');

		const tv = await world.openTv();
		await tv.locator(SEL.tvScene).waitFor({ state: 'attached' });

		const seen: Transition[] = [];
		const started = Date.now();
		let last: AudibleSample | null = null;
		while (Date.now() - started < SAMPLE_DEADLINE_MS) {
			const s = await sampleAudible(tv);
			last = s;
			if (s.src) {
				const tail = seen[seen.length - 1];
				if (!tail || tail.src !== s.src) seen.push({ ...s, at: Date.now() - started, samples: 1 });
				else {
					tail.lastName = s.name;
					tail.samples += 1;
				}
			}
			// The series is complete once the SECOND src has been audible long enough for the wall to have
			// repainted; sampling past that adds nothing the claims read.
			if (seen.length >= 2 && (seen[seen.length - 1]?.samples ?? 0) >= SETTLE_SAMPLES) break;
			await new Promise((r) => setTimeout(r, SAMPLE_MS));
		}

		const series = seen
			.map(
				(s) =>
					`  +${s.at}ms  src=…${s.src.slice(-28)}  name="${s.name}"` +
					`${s.lastName && s.lastName !== s.name ? ` → "${s.lastName}"` : ''}  song="${s.song}"`
			)
			.join('\n');
		const detail = `audible-src transitions:\n${series || '  (none)'}\nlast sample: ${JSON.stringify(last)}`;

		expect(
			seen.length,
			`saw ${seen.length} distinct audible src(s) — ${seen.length < 2 ? 'the handover never happened' : ''}\n${detail}`
		).toBeGreaterThanOrEqual(2);

		const n1 = seen[0]?.lastName ?? seen[0]?.name ?? '';
		const n2 = seen[1]?.lastName ?? seen[1]?.name ?? '';
		expect(
			n1 !== n2 && !!n1 && !!n2,
			`song 1 showed "${n1}", song 2 showed "${n2}" — identical means the room keeps the old singer's ` +
				`name up\n${detail}`
		).toBe(true);
		expect(
			['LT-A', 'LT-B'].includes(n1) && ['LT-A', 'LT-B'].includes(n2),
			`expected two of [LT-A, LT-B], got "${n1}" and "${n2}"\n${detail}`
		).toBe(true);
	} finally {
		await worker.stop();
	}
});
