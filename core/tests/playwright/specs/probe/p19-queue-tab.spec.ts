// P19 — the clock, with a song on stage and NOBODY reporting its position. This file held four claims about the old
// QUEUE TAB; three went with `/queue` (its join gate is route-groups.spec.ts's, a line row's grip by keyboard is
// line.spec.ts's G-20-AT-07). The clock is read on the song card at `/now` (C1c NowCard, #2007).
import { WebSocket } from 'ws';
import { test, expect } from '../../world/fixtures';
import { HELLO } from '../../world/frames';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';

const QUERY_A = 'caroline';

/**
 * The clock, with a song on stage and NOBODY reporting its position — which is the state a room is in whenever
 * the display has not been attached yet, or has gone.
 *
 * ONE SERIES, TWO CLAIMS, because they are two readings of the same samples and a second drive would be a second
 * playback with its own timing:
 *   · MONOTONIC. The route mirrored `room.playback` as an object, and `proxy()` has no identity cache, so every
 *     room emit minted a fresh proxy and re-ran the anchor effect — which rewrote the position to the last
 *     broadcast one even when nothing had changed. The client heartbeat is 15s and the server answers every
 *     `hello` with `playback:state`, so an idle phone's clock sawtoothed backwards four times a minute.
 *   · CAPPED AT THE SONG'S LENGTH. The old `drawPosition` extrapolated with no duration term (`playheadSec` caps),
 *     so the elapsed figure ran past the end while `formatRemaining` pinned at −0:00 and the two halves disagreed.
 * The fixture tracks are EIGHT SECONDS, which is what makes both observable inside one short window: the cap
 * bites at 8s and the heartbeat reset bit at 15s.
 */
test('with no player reporting, the clock never goes backwards and never passes the end of the song', async ({
	world
}) => {
	// A real worker: only a READY song is promoted to playing by `reconcileOnReady`, and that promotion is what sets
	// `isPlaying` with no display attached.
	const worker = await startFakeWorker(world);
	// A TV that holds the seat and never reports. With no TV at all the room's own clock ends an 8 s song 2 s past its
	// end (#4597), long before the 15 s heartbeat; a connected TV gone quiet gets 20 s, which outlasts the series.
	const tv = new WebSocket(`${world.baseURL.replace(/^http/, 'ws')}/ws?role=tv`, {
		headers: { cookie: `${world.tvCookie.name}=${world.tvCookie.value}` }
	});
	await new Promise((res, rej) => (tv.once('open', res), tv.once('error', rej)));
	tv.send(HELLO);
	try {
		const phone = await world.openPhone('P19Clock');
		const track = await world.awaitDemoTrack(QUERY_A);
		const res = await phone.request.post('/api/process', { data: { mediaId: track.id } });
		if (!res.ok()) throw new Error(`/api/process refused "${track.title}": ${res.status()} ${await res.text()}`);
		await expect
			.poll(
				async () => {
					const body = (await phone.request.get('/api/library').then((r) => r.json())) as {
						library: { id: string; instrumentalRef?: string | null }[];
					};
					return body.library.some((m) => m.id === track.id && !!m.instrumentalRef);
				},
				{ timeout: 60_000, message: `"${track.title}" never reached ready with an instrumental ref` }
			)
			.toBe(true);

		await queueReady(phone, QUERY_A, track.id);
		// The singer's own phone goes to /turn for their song, so another phone in the room reads the clock: the song
		// card (C1c NowCard) at /now (#2007). On a phone that is the Now page (ENC-NGNOW-001), whose readout while the
		// song plays is the time left ("−0:05"), so each sample is turned into the time gone against the song's length.
		const watcher = await world.openPhone('P19Watch');
		await watcher.goto('/now');
		const elapsed = watcher.locator('[data-now-card="playing"] .time span').first();
		await expect(elapsed).toBeVisible({ timeout: 30_000 });
		// The CAP, read off the fixture rather than typed: seed.ts writes 8-second tones and core measures them
		// with ffmpeg, so the song's own duration is the only honest ceiling.
		const cap = Math.round(track.durationSec);

		// Past the 15s heartbeat by a clear margin, sampled every second because the readout is a whole number of
		// seconds and the defect was a 14-second step.
		const SAMPLES = 22;
		const series: number[] = [];
		for (let i = 0; i < SAMPLES; i += 1) {
			const text = ((await elapsed.textContent()) ?? '').trim();
			const m = /^(−?)(\d+):(\d\d)$/.exec(text);
			if (!m) throw new Error(`the clock's readout is unreadable (${JSON.stringify(text)}), so no series exists`);
			const sec = parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
			series.push(m[1] ? cap - sec : sec);
			await new Promise((r) => setTimeout(r, 1000));
		}
		const detail = JSON.stringify(series);
		// FIXTURE INVARIANT: a frozen clock satisfies both claims below vacuously, so prove it ticked at all.
		if (series[series.length - 1]! <= series[0]!) {
			throw new Error(`the clock never advanced (${detail}); with nothing ticking neither claim has a subject`);
		}
		const backwards = series.findIndex((v, i) => i > 0 && v < series[i - 1]!);
		expect(backwards, `the clock stepped backwards at sample ${backwards}: ${detail}`).toBe(-1);
		expect(Math.max(...series), `the clock printed past the end of a ${cap}s song: ${detail}`).toBeLessThanOrEqual(cap);
	} finally {
		tv.close();
		await worker.stop();
	}
});
