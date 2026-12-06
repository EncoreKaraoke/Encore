// THE TV SAYS A SONG IS BEING MADE FOR AS LONG AS THE PHONES DO — from the tap until the song is ready to sing.
// Two windows on the old TV said "Waiting for someone to pick a song…" over a song every phone showed as "Making
// karaoke…":
//   - the first seconds of a FRESH room: its first add is patch rev 1, which WsClient's gap check (past rev 1) let
//     through, and the TV applies no patch, so the song reached the TV only with the next 15 s heartbeat;
//   - stems done → ready: the lobby counted "has no instrumental", so a song still being aligned read as picked-nothing.
// On the new TV (#2154's switch) the sign is T-05, "Getting Maya's song ready", up to the stems. Once they are done
// the song can play, so the room moves it on while its lyrics are still being timed: the TV names it up next (T-02,
// then T-09's "Up next") and starts it, while the phone still says "Making karaoke…". Either way the TV names her
// song; the lie would be a screen that doesn't. Sampled from the outside: the TV's screen against the library's own
// word on the song (not ready until it has both its instrumental and its lyrics), read as the phone. The old Queue
// tab's processing card went with `/queue`. `TIMELINE_SHOTS=<dir>` also writes TV 1920 and phone 390 stills of the
// queued → ready timeline.
//
// Dropped: the 2.5 s bound on the first sign (no timing budgets in the switch ports); the first sign must instead come
// before the stems are done, which the old 15 s wait would miss here.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const SONG = 'caroline';
const SAMPLE_MS = 250;
const MAKING = "Getting Maya's song ready";

interface Sample {
	t: number;
	screen: string | null;
	/** The screen's words, in one line. */
	text: string;
	phoneMaking: boolean;
	aligning: boolean;
}

test('the TV names a song being made from the tap until it is ready, aligning included', async ({ world }) => {
	test.setTimeout(180_000);
	const shots = process.env.TIMELINE_SHOTS;
	if (shots) mkdirSync(shots, { recursive: true });
	const worker = await startFakeWorker(world, { slowMs: 2_500 });
	try {
		const track = await world.awaitDemoTrack(SONG);
		const phone = await world.openPhone('Maya');
		await openBrowseFromHome(phone);
		await phone.locator(SEL.search).fill(SONG);
		const sing = phone
			.locator(SEL.songRow)
			.filter({ hasText: new RegExp(SONG, 'i') })
			.locator(SEL.singAction);
		await sing.first().waitFor();
		// The TV opens LAST, so its next heartbeat is a whole beat away from the tap below.
		const tv = await world.openTv();
		const main = tv.locator('main[data-ui="enc-tv"]');
		await expect(main).toHaveAttribute('data-screen', 'T-02');

		const t0 = Date.now();
		await sing.first().click();
		// The phone stays where it tapped: a navigation here would kill the tap's process-then-queue mid-flight on a
		// loaded host, and no turn would ever exist (#1722).
		/** Still being made: not yet in the library's ready list with both refs. */
		const beingMade = async () => {
			const body = (await phone.request.get(`/api/search?q=${SONG}`).then((r) => r.json())) as {
				ready: { id: string; instrumentalRef?: string | null; lyricsRef?: string | null }[];
			};
			return !body.ready.some((r) => r.id === track.id && !!r.instrumentalRef && !!r.lyricsRef);
		};
		// The stage rides `media:status` only, so a listener socket records it; the window under test is `aligning`.
		await phone.evaluate(async () => {
			const w = window as unknown as { __stage?: string };
			const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
			ws.onmessage = (ev: MessageEvent<string>) => {
				const f = JSON.parse(ev.data);
				for (const m of (f.t === 'snapshot' || f.t === 'delta' ? (f.legacy ?? []) : f.t ? [] : [f]) as {
					type?: string;
					status?: string;
				}[])
					if (m.type === 'media:status' && m.status) w.__stage = m.status;
			};
			await new Promise((r) => (ws.onopen = r));
			// A socket hears the room only after its hello is answered (D-01).
			ws.send(JSON.stringify({ t: 'hello' }));
		});

		const samples: Sample[] = [];
		const shot = async (name: string) => {
			if (!shots) return;
			await tv.screenshot({ path: join(shots, `tv-1920-${name}.png`) });
			await phone.screenshot({ path: join(shots, `phone-390-${name}.png`) });
		};
		const taken = new Set<string>();
		const shootOnce = async (name: string) => {
			if (taken.has(name)) return;
			taken.add(name);
			await shot(name);
		};
		while (Date.now() - t0 < 120_000) {
			const s: Sample = {
				t: Date.now() - t0,
				screen: await main.getAttribute('data-screen'),
				text: (await main.innerText()).replace(/\s+/g, ' '),
				phoneMaking: await beingMade(),
				aligning: (await phone.evaluate(() => (window as unknown as { __stage?: string }).__stage)) === 'aligning'
			};
			samples.push(s);
			if (s.t > 500) await shootOnce('1-queued');
			if (s.t > 4_000 && !s.aligning && s.phoneMaking) await shootOnce('2-separating');
			if (s.aligning) await shootOnce('3-aligning');
			if (!s.phoneMaking && s.t > 2_000) break;
			await phone.waitForTimeout(SAMPLE_MS);
		}
		await phone.waitForTimeout(2_000);
		await shootOnce('4-ready');

		const timeline = samples
			.map((s) => `${s.t}ms phone=${s.phoneMaking} align=${s.aligning} tv=${s.screen} ${s.text.slice(0, 120)}`)
			.join('\n');
		const making = (s: Sample) => s.screen === 'T-05' && s.text.includes(MAKING);
		const named = (s: Sample) => making(s) || /caroline/i.test(s.text);
		const firstSign = samples.find(making);
		expect(firstSign, `the TV never showed T-05 "${MAKING}":\n${timeline}`).toBeDefined();
		// The first window: the sign came while the stems were still being made, not with a later patch.
		const firstAligning = samples.find((s) => s.aligning);
		expect(firstSign!.t, `T-05 came only once the stems were done (${firstSign!.t} ms):\n${timeline}`).toBeLessThan(
			firstAligning?.t ?? Infinity
		);
		// The premise of the second window: the film reached stems-done-lyrics-pending at least once.
		expect(
			samples.some((s) => s.aligning && s.phoneMaking),
			`never sampled the aligning window:\n${timeline}`
		).toBe(true);
		// Up to the stems, T-05 throughout.
		const early = samples.filter((s) => s.t >= firstSign!.t && s.phoneMaking && !s.aligning && !making(s));
		expect(early, `the TV left T-05 before the stems were done:\n${timeline}`).toEqual([]);
		const lies = samples.filter((s) => s.t >= firstSign!.t && s.phoneMaking && !named(s));
		expect(lies, `the TV didn't name the song while the phone said "Making karaoke…":\n${timeline}`).toEqual([]);
	} finally {
		await worker.stop();
	}
});
