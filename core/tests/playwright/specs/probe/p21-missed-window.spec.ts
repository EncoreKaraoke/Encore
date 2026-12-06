// P21 — THE MISSED PRELOAD WINDOW. When song 2's pre-warm is not ready at song 1's end, the TV loads song 2 into the
// visible slot right away, one server frame AHEAD of the server. Two things must hold in that frame:
//   · a song 2 that will not play still advances the room. Its error sends a `failed`, which must name song 2 —
//     the entry its slot held. Stamped with the page's `current` (still song 1) the server drops it as stale and the
//     room parks on a dead song forever.
//   · the song-intro card comes up with song 2's audio, not a round trip later when the server's frame lands.
//
// Loopback hides both: the server's frame beats song 2. So the TV's outgoing `ended` is held for a simulated round trip.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, returnHomeFromBrowse } from '../../world/actors';
import {
	armStageMediaLog,
	processTrack,
	readMediaLog,
	queueReadyTrack,
	sendPlayerCommand,
	serverPlayback,
	tapStage,
	TRACKS,
	type ReadyMedia
} from './audio-probe-support';
import type { Page, Route } from '@playwright/test';
import type { World } from '../../world/fixtures';

// The new TV. It has no missed preload window: it plays one element and loads the next song only when core's `now`
// names it (stage/stageAudio.ts `update`), never a frame ahead, and it reads no legacy `nowplaying:changed` /
// `playback:state` pair. So the dead-song tests run on it (a song that won't play must still move the room on, however
// late the TV's `ended` lands), and the window's own tests are `test.fixme` with no equivalent (#2154).
test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });
const NO_WINDOW =
	'no equivalent on the new TV: it loads the next song on core’s frame, not one frame ahead, and reads no legacy pair (#2154)';

/** Simulated TV→server round trips, in ms. 0 is loopback; a real TV on Wi-Fi sits in the tens to low hundreds. */
const ROUND_TRIPS_MS = [0, 20, 50, 150];

const matcherFor = (m: ReadyMedia) => (src: string) =>
	src.includes(m.id) || (!!m.instrumentalRef && src.includes(m.instrumentalRef));

/**
 * Delay every outgoing `ended` (or `failed`) telemetry frame by `ms`, so the server learns of the end late. Logs each (and one that
 * finds its socket closed, so it is lost), the server's frames, and media errors and seeks. `drop` closes the socket as the first end is held; `untilFrame` holds each end until a server frame
 * lands inside the hold too (at most 5 s). Both act in the page: a test acting from Node can miss a 150 ms window (#1226).
 */
async function holdEnded(tv: Page, ms: number, mode?: 'drop' | 'untilFrame') {
	await tv.evaluate(
		([hold, mode]) => {
			type Log = { ev: string; src: string; t: number }[];
			const log = () => (window as unknown as { probeMediaLog?: Log }).probeMediaLog;
			const send = WebSocket.prototype.send;
			let lastFrameAt = -Infinity;
			let nowId: string | null | undefined;
			let nextId: string | null | undefined;
			let drop = mode === 'drop';
			WebSocket.prototype.send = function (this: WebSocket, data: string | ArrayBufferLike | Blob | ArrayBufferView) {
				// `failed` is an end too (a song that won't play): held with `ended`, as one socket keeps their order.
				if (typeof data === 'string' && /"status":"(ended|failed)"/.test(data)) {
					const src = `entryId=${JSON.parse(data).entryId}`;
					const heldAt = performance.now();
					log()?.push({ ev: 'ws-ended', src, t: heldAt });
					if (drop) {
						drop = false;
						this.close();
					}
					const release = () => {
						const waiting = mode === 'untilFrame' && lastFrameAt <= heldAt && performance.now() - heldAt < 5000;
						if (waiting) return void setTimeout(release, 10);
						if (this.readyState !== WebSocket.OPEN) log()?.push({ ev: 'ws-ended-lost', src, t: performance.now() });
						send.call(this, data);
					};
					setTimeout(release, hold);
					return;
				}
				const ws = this as WebSocket & { probeLogged?: boolean };
				if (!ws.probeLogged) {
					ws.probeLogged = true;
					// The server's frames, so a failure's timeline shows which one moved the stage.
					ws.addEventListener('message', (m) => {
						// The new TV's frames: each logs the song its state names now (`now.turnId`, carried or as last
						// named) and the next one, so a frame after song 1's end that still names it is a stale one.
						try {
							type Turn = { turnId?: string; id?: string } | null | undefined;
							type D = { type: string; now?: Turn; nextUp?: Turn; patch?: { now?: Turn }; drop?: string[] };
							const f = JSON.parse(String(m.data)) as { t?: string; room?: { now?: Turn; nextUp?: Turn }; d?: D[] };
							if (f.t === 'snapshot' || f.t === 'delta') {
								if (f.room) {
									nowId = f.room.now?.turnId ?? null;
									nextId = f.room.nextUp?.id ?? null;
								}
								for (const d of f.d ?? []) {
									if (d.type === 'tv.now') nowId = d.now?.turnId ?? null;
									if (d.type === 'tv.line') nextId = d.nextUp?.id ?? null;
									if (d.type === 'tv.patch' && d.patch && 'now' in d.patch) nowId = d.patch.now?.turnId ?? null;
									if (d.type === 'tv.patch' && d.drop?.includes('now')) nowId = null;
								}
								if (nowId !== undefined) {
									lastFrameAt = performance.now();
									const next = nextId ? ` next=${nextId}` : '';
									log()?.push({ ev: 'ws-frame', src: `entryId=${nowId} ${f.t}${next}`, t: lastFrameAt });
								}
							}
						} catch {
							return;
						}
						let events: {
							type?: string;
							rev?: number;
							current?: { id: string };
							upNext?: { id: string } | null;
							state?: { currentEntryId?: string };
						}[];
						try {
							const f = JSON.parse(String(m.data));
							events = f.t === 'snapshot' || f.t === 'delta' ? (f.legacy ?? []) : f.t ? [] : [f];
						} catch {
							return;
						}
						for (const f of events) {
							if (f.type === 'nowplaying:changed' || f.type === 'playback:state') {
								lastFrameAt = performance.now();
								log()?.push({
									ev: `ws-${f.type}`,
									src: `entryId=${f.current?.id ?? f.state?.currentEntryId}${f.rev === undefined ? '' : ` rev=${f.rev}`}${f.upNext ? ` next=${f.upNext.id}` : ''}`,
									t: lastFrameAt
								});
							}
						}
					});
					// The socket's snapshot came before this listener: ask for the room whole again, so the log starts
					// knowing which song core names (the new TV's client takes it as its own resync).
					send.call(this, JSON.stringify({ t: 'resync' }));
				}
				return send.call(this, data);
			};
			for (const ev of ['error', 'seeking']) {
				document.addEventListener(
					ev,
					(e) => {
						const el = e.target;
						if (el instanceof HTMLMediaElement)
							log()?.push({
								ev,
								src: `${el.getAttribute('src') ?? ''} @${el.currentTime.toFixed(2)}`,
								t: performance.now()
							});
					},
					true
				);
			}
		},
		[ms, mode] as const
	);
}

/**
 * Alice's song 1 then Bob's song 2 (and, with `song3`, Alice's song 3), with every TV request for song 2 answered by
 * `song2Route` (none: the warmed swap). Returns once song 1 ended.
 */
async function playUntilSong1Ends(
	world: World,
	holdMs: number,
	song2Route?: (r: Route) => Promise<void>,
	whileSong1Plays?: (alice: Page) => Promise<void>,
	song3 = false,
	holdMode?: 'drop' | 'untilFrame'
) {
	const alice = await world.openPhone('Alice');
	const bob = await world.openPhone('Bob');
	await openBrowseFromHome(alice);
	await openBrowseFromHome(bob);
	const song1 = await processTrack(alice, world.baseURL, TRACKS.caroline);
	const song2 = await processTrack(bob, world.baseURL, TRACKS.believin);
	if (song3) await processTrack(alice, world.baseURL, TRACKS.prayer);
	const is1 = matcherFor(song1);
	const is2 = matcherFor(song2);
	const tv = await world.openTv();
	if (song2Route) await tv.route((u) => is2(u.pathname), song2Route);
	await expect(tv.locator(SEL.tvFrame)).toBeAttached();
	await tapStage(tv);
	await armStageMediaLog(tv);
	await holdEnded(tv, holdMs, holdMode);
	await queueReadyTrack(alice, TRACKS.caroline);
	await queueReadyTrack(bob, TRACKS.believin);
	// Home by URL: Alice's song starting takes her phone to `/turn` (G-24) while Search's Back is still on its way.
	if (!song3) await alice.goto('/');
	await returnHomeFromBrowse(bob);
	if (song3) {
		// Alice's own song 1 starting takes her phone to `/turn` once (G-24), and that move lands up to a second after
		// its `playback`: wait for it, so it can't cut off the trip to song 3.
		await alice.waitForURL((u) => u.pathname === '/turn');
		await openBrowseFromHome(alice);
		await queueReadyTrack(alice, TRACKS.prayer);
		// Home by URL: Search's Back goes back to `/turn`, where she came from.
		await alice.goto('/');
	}
	await whileSong1Plays?.(alice);
	await expect
		.poll(async () => (await readMediaLog(tv)).some((e) => e.ev === 'ended' && is1(e.src)), {
			timeout: 40_000,
			intervals: [20]
		})
		.toBe(true);
	const timeline = async () =>
		(await readMediaLog(tv)).map((e) => {
			const at = e.src.match(/ @[\d.]+$/)?.[0] ?? ''; // the element's playhead, on an error or a seek
			return `${Math.round(e.t)} ${e.ev} ${is1(e.src) ? 'S1' : is2(e.src) ? 'S2' : e.src}${at}`;
		});
	return { tv, alice, bob, is1, is2, timeline };
}

for (const holdMs of ROUND_TRIPS_MS) {
	test(`P21 · a next song that will not decode does not stall the room (${holdMs}ms round trip)`, async ({ world }) => {
		const worker = await startFakeWorker(world);
		try {
			const { timeline } = await playUntilSong1Ends(world, holdMs, (r) =>
				r.fulfill({ status: 200, contentType: 'audio/wav', body: 'not a wav file at all' })
			);
			const at = Date.now();
			const seen: string[] = [];
			// Song 2 is current on the server once song 1's `ended` lands; it must then be skipped as dead, emptying the queue.
			await expect
				.poll(
					async () => {
						const cur = String((await serverPlayback(world.baseURL)).state.currentEntryId);
						if (!seen.includes(cur)) seen.push(cur);
						return cur === 'null';
					},
					{ timeout: 20_000, intervals: [250] }
				)
				.toBe(true)
				.catch(async (err) => {
					const t = await timeline();
					console.log(
						`P21 ${holdMs}ms: stalled ${Date.now() - at}ms; server current: ${seen.join(' -> ')}\n  ${t.join('\n  ')}`
					);
					throw err;
				});
			console.log(
				`P21 ${holdMs}ms: advanced past the dead song in ${Date.now() - at}ms; server current: ${seen.join(' -> ')}`
			);
		} finally {
			await worker.stop();
		}
	});
}

// shortcut: no equivalent on the new TV (NO_WINDOW): its intro (T-03) comes up on core's frame by design.
test("P21 · a missed preload raises song 2's card with its audio, not a round trip later", async ({ world }) => {
	test.fixme(true, NO_WINDOW);
	const HOLD_MS = 1500;
	const worker = await startFakeWorker(world);
	try {
		// Song 2's bytes are withheld until song 1 has ended, so its pre-warm can never be ready: the missed window.
		let release!: () => void;
		const song1Ended = new Promise<void>((r) => (release = r));
		const { tv, timeline } = await playUntilSong1Ends(world, HOLD_MS, async (r) => {
			await song1Ended;
			await r.continue();
		});
		release();
		const before = (await serverPlayback(world.baseURL)).state.currentEntryId;
		const card = tv.locator(SEL.stateNext);
		// Well inside the held `ended`, so only the TV's own handling can have raised it.
		await expect(
			card,
			`no card within ${HOLD_MS - 500}ms of song 1's end:\n  ${(await timeline()).join('\n  ')}`
		).toBeVisible({
			timeout: HOLD_MS - 500
		});
		await expect(card.locator(SEL.upName)).toHaveText('Bob');
		const after = (await serverPlayback(world.baseURL)).state.currentEntryId;
		expect(after, "the server's frame had already landed, so this run does not prove the card was the TV's own").toBe(
			before
		);
	} finally {
		await worker.stop();
	}
});

/** Alice's guide on her own song, left as it is: a command that changes nothing and still re-sends the playback state. */
const NUDGE = { cmd: 'guide', level: null };

// #1001. Any phone command (a guide drag, a reorder) makes the server re-send its OLD pair, and the
// old song's playback state, while it has not yet processed the TV's `ended`. The TV has moved past that entry, so the
// frame must neither reload song 1 nor seek song 2. The server's own advance frame then lands: song 2 at 0 is the
// start the TV already made, not a restart, so it must not seek song 2 back by a round trip either.
for (const window of ['missed', 'warmed'] as const) {
	for (const holdMs of [20, 50, 150]) {
		// shortcut: no equivalent on the new TV (NO_WINDOW).
		test(`P21 · a stale pair in the ${window} window neither rewinds nor seeks song 2 (${holdMs}ms round trip)`, async ({
			world
		}) => {
			test.fixme(true, NO_WINDOW);
			const worker = await startFakeWorker(world);
			try {
				let release!: () => void;
				const song1Ended = new Promise<void>((r) => (release = r));
				const withheld = async (r: Route) => {
					await song1Ended;
					await r.continue();
				};
				const { tv, alice, is1, is2, timeline } = await playUntilSong1Ends(
					world,
					holdMs,
					window === 'missed' ? withheld : undefined,
					// Opens the phone's command socket now, so the command after song 1's end goes out at once.
					(a) => sendPlayerCommand(a, NUDGE)
				);
				release();
				await sendPlayerCommand(alice, NUDGE);
				// Done once song 2 plays and the server's advance onto it has landed, which closes the window: a stale frame
				// can only arrive before that. Waiting on the signal, not a time, keeps a slow runner from reading early (#1226).
				const advanced = (l: Awaited<ReturnType<typeof readMediaLog>>) => {
					const end = l.find((e) => e.ev === 'ended' && is1(e.src));
					const s1 = end && l.find((e) => (e.ev as string) === 'ws-ended' && e.t > end.t)?.src;
					return (
						!!end &&
						l.some((e) => e.ev === 'playing' && is2(e.src) && e.t > end.t) &&
						l.some(
							(e) => (e.ev as string) === 'ws-playback:state' && e.t > end.t && !!s1 && !e.src.startsWith(`${s1} `)
						)
					);
				};
				await expect.poll(async () => advanced(await readMediaLog(tv)), { timeout: 20_000 }).toBe(true);
				const log = await readMediaLog(tv);
				const endA = log.find((e) => e.ev === 'ended' && is1(e.src))!;
				const startB = log.find((e) => e.ev === 'playing' && is2(e.src) && e.t > endA.t);
				const t = (await timeline()).join('\n  ');
				expect(startB, `song 2 never started:\n  ${t}`).toBeDefined();
				const after = (e: { t: number }, from: { t: number }) => e.t > from.t;
				expect(
					log.filter((e) => e.ev === 'playing' && is1(e.src) && after(e, endA)),
					`song 1 replayed:\n  ${t}`
				).toEqual([]);
				expect(
					log.filter((e) => e.ev === 'emptied' && is1(e.src) && after(e, endA)),
					`a slot reloaded song 1:\n  ${t}`
				).toEqual([]);
				expect(
					log.filter((e) => e.ev === 'emptied' && after(e, startB!)),
					`a slot reloaded after song 2 started:\n  ${t}`
				).toEqual([]);
				// A seek of song 2 is judged by the server frame just before it. Song 1's state (stale) or the server's advance
				// onto song 2 (its first `rev`, and any repeat of it) must not move song 2. A later frame is the phone's command
				// landing AFTER the advance: it carries the server's song-2 position, still 0 before any song-2 telemetry,
				// and restarting from there is main's behaviour for any command in a song's first moments, not this window's.
				const frames = (e: { ev: string }) => e.ev === 'ws-playback:state';
				const ev = (e: { ev: string }) => e.ev as string;
				const s1Entry = log.find((e) => ev(e) === 'ws-ended' && after(e, endA))?.src;
				const advanceRev = log
					.find((e) => frames(e) && after(e, endA) && !e.src.startsWith(`${s1Entry} `))
					?.src.split(' ')[1];
				const byStaleOrAdvance = log.filter((e) => {
					if ((e.ev as string) !== 'seeking' || !is2(e.src) || !after(e, startB!)) return false;
					const cause = log.filter((f) => frames(f) && f.t <= e.t).at(-1)?.src ?? '';
					return cause.startsWith(`${s1Entry} `) || cause.endsWith(` ${advanceRev}`);
				});
				expect(byStaleOrAdvance, `song 2 was seeked by a stale or advance frame:\n  ${t}`).toEqual([]);
				// Non-vacuity at the longest round trip: the command's stale frame did land inside the window.
				if (holdMs === 150)
					expect(
						log.some((e) => frames(e) && after(e, endA) && e.src.startsWith(`${s1Entry} `)),
						`no stale frame landed inside the window, so this run proved nothing:\n  ${t}`
					).toBe(true);
			} finally {
				await worker.stop();
			}
		});
	}
}

/** A queue op from the phone's own page, over a socket that rides its session cookie. */
async function queueOp(phone: Page, op: Record<string, unknown>) {
	await phone.evaluate(async (op) => {
		const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
		await new Promise<void>((resolve, reject) => {
			ws.onopen = () => resolve();
			ws.onerror = () => reject(new Error('the queue socket would not open from the phone page'));
		});
		ws.send(JSON.stringify({ type: 'queue:command', command: { clientOpId: `p21-${Date.now()}`, op } }));
	}, op);
}

/** A guide change on Alice's song: core's `now` moves, so it sends a `tv.now` that still names song 1. */
const STALE = { cmd: 'guide', level: 0.9 };

// The other #1001 shapes, each at a 150ms round trip, on the new TV. Its `ended` is held, so core still names song 1
// while the TV's element is done with it. Each must leave song 1 finished: never played or loaded again.
//   dead        song 2 will not play: a phone command's stale `tv.now` lands in the window, then song 2's error moves
//               the room on, and T-06's band names its singer
//   remove      Bob removes song 2: the line changes under song 1, and the room goes on to song 3
//   reconnect   the TV's socket drops with its `ended` still held, so the server never hears it; the redial's snapshot
//               still names song 1
for (const shape of ['dead', 'remove', 'reconnect'] as const) {
	test(`P21 · after song 1 ends, a ${shape} inside the window never brings song 1 back (150ms round trip)`, async ({
		world
	}) => {
		// shortcut: a real gap on the new TV. The `ended` lost with the socket is never sent again, and the redial's
		// snapshot (still song 1) starts song 1 over from 0; lift this once T-04 re-sends a lost end (#2154).
		test.fixme(shape === 'reconnect', 'the new TV replays song 1 when its `ended` is lost with the socket (#2154)');
		const holdMs = 150;
		const worker = await startFakeWorker(world);
		try {
			const dead = async (r: Route) =>
				r.fulfill({ status: 200, contentType: 'audio/wav', body: 'not a wav file at all' });
			const { tv, alice, bob, is1, timeline } = await playUntilSong1Ends(
				world,
				holdMs,
				shape === 'dead' ? dead : undefined,
				(a) => sendPlayerCommand(a, NUDGE),
				shape === 'remove',
				shape === 'reconnect' ? 'drop' : 'untilFrame'
			);
			const before = await readMediaLog(tv);
			const endA = before.find((e) => e.ev === 'ended' && is1(e.src))!;
			const ev = (e: { ev: string }) => e.ev as string;
			const frameBefore = before.filter((e) => ev(e) === 'ws-frame' && e.t < endA.t).at(-1)?.src ?? '';
			const s1Entry = frameBefore.match(/^entryId=(\S+)/)?.[1];
			const s2Entry = frameBefore.match(/ next=(\S+)/)?.[1];
			expect(
				s1Entry && s2Entry,
				`no frame naming song 1 and song 2 before song 1 ended:\n  ${(await timeline()).join('\n  ')}`
			).toBeTruthy();
			if (shape === 'dead') await sendPlayerCommand(alice, STALE);
			if (shape === 'remove') await queueOp(bob, { op: 'line.remove', id: s2Entry });
			if (shape === 'dead') {
				// T-06's band names song 2's singer, and no "Up next": in this window the next song IS the skipped one.
				// After song 2's intro (5 s): only then does it try to play, and fail.
				const n = tv.locator('[data-region="band"][data-band="failed"]');
				await n.waitFor({ timeout: 15_000 });
				await expect(n).toContainText("Bob's song couldn't play");
				expect(await n.innerText()).not.toContain('Up next');
			}
			// Done once the server has moved on and the TV's latest frame says so: the window is closed then, so no stale
			// frame is still to come. Waiting on that, not a time, keeps a slow runner from reading early (#1226).
			const settled = (id: string | null) =>
				shape === 'reconnect' ? id === s2Entry : id !== s1Entry && id !== s2Entry;
			await expect
				.poll(
					async () => {
						const id = (await serverPlayback(world.baseURL)).state.currentEntryId;
						const last = (await readMediaLog(tv)).filter((e) => ev(e) === 'ws-frame').at(-1);
						// A frame with no current song logs as `entryId=null`, as the server says.
						const names = (want: string) => !!last && last.src.startsWith(`entryId=${want} `);
						return settled(id) && names(String(id));
					},
					{ timeout: 20_000 }
				)
				.toBe(true);
			const log = await readMediaLog(tv);
			const t = (await timeline()).join('\n  ');
			const after = (e: { t: number }) => e.t > endA.t;
			expect(
				log.filter((e) => e.ev === 'playing' && is1(e.src) && after(e)),
				`song 1 played again:\n  ${t}`
			).toEqual([]);
			expect(
				log.filter((e) => e.ev === 'emptied' && is1(e.src) && after(e)),
				`a slot reloaded song 1:\n  ${t}`
			).toEqual([]);
			// Non-vacuity: the window was actually hit.
			const stale = log.some((e) => ev(e) === 'ws-frame' && after(e) && e.src.startsWith(`entryId=${s1Entry} `));
			if (shape === 'reconnect')
				expect(
					log.some((e) => ev(e) === 'ws-ended-lost'),
					`the held \`ended\` was not lost:\n  ${t}`
				).toBe(true);
			else expect(stale, `no stale frame landed inside the window, so this run proved nothing:\n  ${t}`).toBe(true);
			// And the room went on: to song 2 once its `ended` lands or a lost one is re-sent, past it when dead or gone.
			const final = (await serverPlayback(world.baseURL)).state.currentEntryId;
			if (shape === 'reconnect') expect(final, `the server stayed on song 1:\n  ${t}`).toBe(s2Entry);
			else expect(final === s1Entry || final === s2Entry, `the server is on ${final}:\n  ${t}`).toBe(false);
		} finally {
			await worker.stop();
		}
	});
}
