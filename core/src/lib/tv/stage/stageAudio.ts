// T-04 slice 2 (04 §5, TV-32..35; 00 §12): the new TV's song player. One `<audio>` element, routed once into the
// page's one AudioContext (`clock.ts`): a 4-way splitter feeds the instrumental and guide gains (a guide mix carries
// the guide on channels 3/4; a plain stem has none there), then the pitch worklet when there is one, then the
// speakers. It follows the room's `now` (song, play and pause, a real jump, key and guide level) and anchors the song
// clock on the element's own events, so the lyrics and progress read what the room hears. A stall shows Catching up
// after 1 s, reloads at the watchdog's 4 s (not a first fetch still waiting on its first byte) and reports the song
// failed at 8 s; a play() refused for want of a gesture is no stall (#4505). Timeouts only, nothing per frame. A new
// file under the same turn mid-song (a key a worker made, #5645) fades in on a second element, which then takes over.
// It builds its own graph; from pitch-shift.ts it takes the worklet's source, its load bound, the key's settle and
// the shifter's delay.
import { clampKeyShift, type TvSnapshot } from '$lib/contract';
import type { createClock } from '../clock';
import {
	PITCH_WORKLET_SOURCE,
	SHIFT_SETTLE_MS,
	semitonesToRatio,
	shifterDelaySec,
	WORKLET_LOAD_MS
} from '../pitch-shift';
import { seekPlan } from '../playhead-sync';
import { playheadSec } from '$lib/playhead';
import { serverClock } from '../server-clock.svelte';
import { STALL_FAIL_MS, STALL_RETRY_MS } from '../stall-watchdog';
import { telemetryFrame, type TelemetryFrame } from '../telemetry';

type TvNow = NonNullable<TvSnapshot['now']>;
type Clock = ReturnType<typeof createClock>;

/** T-04 §5: the audio has waited this long before Catching up shows, and has moved this long before it goes. */
export const SLOW_AFTER_MS = 1000;
export const SLOW_CLEAR_MS = 1000;

/** The file a turn plays: its guide mix whenever it has one, at every guide level, so a guide toggle moves only the
 *  guide gain and never swaps the file mid-song (#5483); else the instrumental stem. */
export function srcOf(now: Pick<TvNow, 'audio'>): string {
	return now.audio.guideUrl || now.audio.stemsUrl;
}

/** #4514: what the shifter adds to the files, which may already be in a key a worker made: nothing while the room
 *  keeps the made key, so the shifter idles. Clamped to the shifter's ±7, which only a jump from one end to the
 *  other passes. */
export function liveShiftOf(now: Pick<TvNow, 'keyShift' | 'audio'>): number {
	return clampKeyShift(now.keyShift - (now.audio.bakedKey ?? 0));
}

/** Where the room's playhead is now (`playheadSec`, the phone's rule too). `wall` is core's time (the page's
 *  `serverClock`), since `positionAt` is stamped on core's clock, not this TV's. */
export const roomSec = (
	now: Pick<TvNow, 'state' | 'positionSec' | 'positionAt' | 'durationSec'>,
	wall = serverClock.now()
): number => playheadSec(now, wall);

export interface StageAudioHooks {
	/** `tv:telemetry` on the TV socket (the server keeps only the room's seated TV's). */
	send: (f: TelemetryFrame) => void;
	/** Catching up: the audio has waited past `SLOW_AFTER_MS`; cleared once it has moved for `SLOW_CLEAR_MS`. */
	onSlow: (slow: boolean) => void;
	/** The song clock starts or stops running (playing, or paused, waiting, ended): a new progress segment. */
	onRun: (running: boolean) => void;
	/** The element landed on a new place (a seek, playing or paused): the clock is there now, a new progress segment. */
	onSeek: () => void;
	/** #4629: whether the TV can reach core now. A stall or a load error while it can't is the link's, not the song's. */
	linkUp: () => boolean;
	/** D-37 (#5048): the graph is built, and the key can move (a pitch shifter loaded) or can't. */
	onCaps?: (canKey: boolean) => void;
	/** #5025: the turn's song can't go on (it ended, or it failed, said or not: offline it isn't, #4629); null once it
	 *  plays again (a Restart, a seek back, a relink). T-16's "after the song" reads it. */
	onStop?: (turnId: string | null) => void;
}

/** #2546: what reaches the worklet as the key changes. The first change goes at once (a new song's preset key is not
 *  late); changes inside the next `SHIFT_SETTLE_MS` go as ONE, the last, when it ends, since each re-anchors the
 *  shifter. Key 0 always goes at once. Within TV-34's "the audio follows in up to 150 ms". */
export function keySender(
	send: (ratio: number) => void,
	timers: { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void } = {
		set: (fn, ms) => setTimeout(fn, ms),
		clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>)
	}
) {
	let sent = 1;
	let wanted = 1;
	let quiet: unknown;
	const post = (ratio: number) => {
		send((sent = ratio));
		timers.clear(quiet);
		quiet = timers.set(() => {
			quiet = undefined;
			if (wanted !== sent) post(wanted);
		}, SHIFT_SETTLE_MS);
	};
	return {
		key(ratio: number): void {
			wanted = ratio;
			if (ratio === sent) return;
			if (ratio === 1 || quiet === undefined) post(ratio);
		},
		stop(): void {
			timers.clear(quiet);
			quiet = undefined;
		}
	};
}

/** #5645: a made key's file swapped in mid-song fades across over this long, the old one out as the new one comes in. */
export const SWAP_FADE_MS = 150;
/** #5645: a swap whose file isn't playing by then is loaded the plain way, under the stall watchdog. */
export const SWAP_GIVE_UP_MS = STALL_FAIL_MS;

/** The graph's nodes, made once per page on the clock's context. */
interface Graph {
	ctx: AudioContext;
	/** Where every element's own gain goes in (the 4-way split). */
	splitter: ChannelSplitterNode;
	guide: GainNode;
	shifter: AudioWorkletNode | null;
	/** Fixture builds: an analyser after the shifter, the tests' ear on what the room hears. */
	tap: AnalyserNode;
}

// vite.config.ts `define`: true in dev and fixture builds, unless ENCORE_TV_FIXTURES=0 (#3785).
declare const __ENCORE_TV_FIXTURES__: boolean | undefined;

export function createStageAudio(first: HTMLAudioElement, clock: Clock, hooks: StageAudioHooks) {
	/** The element the room hears. #5645: a mid-song swap plays the new file on the spare one, then trades them. */
	let el = first;
	let spare: HTMLAudioElement | null = null;
	/** Each element's own gain into the graph, made when it is first captured (once per element, as the browser allows). */
	const inputs = new Map<HTMLAudioElement, GainNode>();
	let graph: Graph | null = null;
	let building: Promise<void> | null = null;
	let now: TvNow | null = null;
	let loaded = '';
	let slowTimer: ReturnType<typeof setTimeout> | undefined;
	let clearTimer: ReturnType<typeof setTimeout> | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let failTimer: ReturnType<typeof setTimeout> | undefined;
	let slow = false;
	let retried = false;
	/** #4629: the song is stopped (a stall's watch is on, or it failed) until it plays again. A link that comes back then
	 *  tries it again (`relinked`): the stop may be the outage's, even one that read as online. */
	let stuck = false;
	let running = false;
	/** The turn this element played to its end: over until the room moves off it. */
	let ended: string | null = null;
	/** Where to start a file whose metadata isn't in yet (a seek before it is lost); null once applied. */
	let pending: number | null = null;
	/** The last `now` this element was put under: a new `headRev` in the same state is a move to a new place (#4419). */
	let under: Pick<TvNow, 'headRev' | 'state'> | null = null;

	function run(on: boolean): void {
		if (on !== running) hooks.onRun((running = on));
	}
	function seek(sec: number): void {
		if (el.readyState >= HTMLMediaElement.HAVE_METADATA) el.currentTime = sec;
		else pending = sec;
	}

	/** The graph, built on the first song: every node before the element's capture, which can't be undone. */
	function build(): Promise<void> {
		building ??= (async () => {
			const ctx = clock.context() as AudioContext;
			let shifter: AudioWorkletNode | null = null;
			// Secure contexts only, and optional: without it the guide still works, the key doesn't move.
			if (ctx.audioWorklet) {
				const url = URL.createObjectURL(new Blob([PITCH_WORKLET_SOURCE], { type: 'application/javascript' }));
				let timer: ReturnType<typeof setTimeout> | undefined;
				const ok = await Promise.race([
					ctx.audioWorklet.addModule(url).then(() => true),
					new Promise<false>((r) => (timer = setTimeout(() => r(false), WORKLET_LOAD_MS)))
				]).catch(() => false);
				clearTimeout(timer);
				if (ok) shifter = new AudioWorkletNode(ctx, 'encore-pitch-shift');
			}
			const splitter = ctx.createChannelSplitter(4);
			const inst = ctx.createChannelMerger(2);
			const voice = ctx.createChannelMerger(2);
			splitter.connect(inst, 0, 0);
			splitter.connect(inst, 1, 1);
			splitter.connect(voice, 2, 0);
			splitter.connect(voice, 3, 1);
			const guide = ctx.createGain();
			hooks.onCaps?.(shifter !== null);
			const bus = shifter ?? ctx.createGain();
			inst.connect(bus);
			voice.connect(guide).connect(bus);
			const tap = ctx.createAnalyser();
			tap.fftSize = 8192;
			bus.connect(tap);
			tap.connect(ctx.destination);
			// Last: the capture, so nothing after it can throw and leave the element owned by a broken graph.
			const own = ctx.createGain();
			own.connect(splitter);
			ctx.createMediaElementSource(el).connect(own);
			inputs.set(el, own);
			graph = { ctx, splitter, guide, shifter, tap };
			// The shifter delays the song by the same at every key, key 0 too (#4274): on the clock once, so the lyrics
			// stay on what the room hears and no key change moves them.
			if (shifter) clock.shifted(shifterDelaySec(ctx.sampleRate));
			if (typeof __ENCORE_TV_FIXTURES__ !== 'undefined' && __ENCORE_TV_FIXTURES__)
				(globalThis as { encStageAudio?: Graph & { el: HTMLAudioElement } }).encStageAudio = Object.defineProperty(
					{ ...graph },
					'el',
					{ get: () => el, enumerable: true }
				) as Graph & { el: HTMLAudioElement };
			apply();
		})();
		return building;
	}

	/** The key and the guide level, at once (TV-34: the screen's key is the clock's, the audio follows). */
	function apply(): void {
		if (!graph || !now) return;
		graph.guide.gain.value = now.guideLevel ?? 0;
		keys.key(semitonesToRatio(liveShiftOf(now)));
	}
	const keys = keySender((ratio) => graph?.shifter?.port.postMessage({ ratio }));

	/** The turn's last word to the room (`ended`, `failed`) and the move it was said under: core drops it once the
	 *  playhead has moved since (#4650), so a move to no new place has it said again. */
	let said: (Pick<TvNow, 'turnId' | 'headRev'> & { status: string }) | null = null;
	/** Between a seek's start and its `seeked`: the clock is still at the old place (#4650). */
	let landing = false;
	function report(status: string): void {
		if (now && (status === 'ended' || status === 'failed')) said = { turnId: now.turnId, status, headRev: now.headRev };
		hooks.send(telemetryFrame(status, now ? { id: now.turnId, headRev: now.headRev } : null, clock.songSec()));
	}

	function setSlow(on: boolean): void {
		if (on !== slow) hooks.onSlow((slow = on));
	}
	/** #4505: a play() the browser refuses while the page's context is suspended (no gesture yet) is not a stall: no
	 *  Catching up, no reload. It is asked again once the context runs, which is when the page has been unlocked (T-07's
	 *  tap, or any other gesture). */
	let unlockWait: (() => void) | null = null;
	/** The room holds its song: paused, or still in its intro (#5352), so nothing may start or watch it. */
	const held = () => !now || now.state === 'paused' || now.state === 'intro';
	/** The song played to its end here: over until the room moves off it, and the room hears it. */
	function playedOut(): void {
		ended = now?.turnId ?? null;
		hooks.onStop?.(ended);
		report('ended');
		clock.stop();
		run(false);
	}
	/** #6344: at its file's end (a seek there, or past a file shorter than the library says), play() would start the song
	 *  over from 0. The song is over here instead, as the element's own `ended` says. */
	const atFileEnd = () =>
		el.ended || (Number.isFinite(el.duration) && el.duration > 0 && el.currentTime >= el.duration);
	function play(): void {
		if (atFileEnd()) return playedOut();
		el.play().catch((e: unknown) => {
			if ((e as { name?: string } | null)?.name !== 'NotAllowedError') return;
			const ctx = graph?.ctx ?? (clock.context() as AudioContext);
			// A context already running brings no `statechange` to wait on (WebKit asks a gesture per element): the
			// watchdog's own path stays, so the reload asks again and the room hears `failed` (the #4508 review).
			if (ctx.state === 'running') return;
			clearStall();
			setSlow(false);
			if (unlockWait) return;
			const onState = () => {
				if (ctx.state !== 'running') return;
				stopUnlockWait();
				if (!held() && el.paused) play();
			};
			ctx.addEventListener?.('statechange', onState);
			unlockWait = () => ctx.removeEventListener?.('statechange', onState);
		});
	}
	function stopUnlockWait(): void {
		unlockWait?.();
		unlockWait = null;
	}
	function clearStall(): void {
		clearTimeout(slowTimer);
		clearTimeout(retryTimer);
		clearTimeout(failTimer);
		slowTimer = retryTimer = failTimer = undefined;
		stuck = false;
	}
	/** The song can't play. With the link down that is the outage's doing: no `failed`, Catching up stays up, and
	 *  `relinked` tries the song again where the room is, so a song that outlived the buffer isn't failed (#4629). */
	function fail(): void {
		stuck = true;
		hooks.onStop?.(now?.turnId ?? null);
		if (hooks.linkUp()) report('failed');
	}

	/** The element waits: the clock holds (the lyrics hold with it), and the watchdog's clock starts. */
	function onWaiting(): void {
		clock.pause();
		// A seek's own wait isn't a stop: `seeked` re-anchors the clock, so the run stays on and the progress is re-made
		// once, where the audio lands (TV-69, #3640). A seek still waiting when Catching up shows is one, below.
		if (!el.seeking) run(false);
		clearTimeout(clearTimer);
		if (slowTimer || unlockWait || held()) return;
		stuck = true;
		slowTimer = setTimeout(() => (setSlow(true), run(false)), SLOW_AFTER_MS);
		// Once per stall: reload the file and pick up where the room is, then give up and say so.
		retryTimer = setTimeout(() => {
			if (retried || !now) return;
			// A first fetch still open with nothing in is a slow cold start, not a hiccup: a reload would restart it from
			// zero, so it is left to land before the 8 s failure (as the old TV's watchdog did).
			if (el.networkState === HTMLMediaElement.NETWORK_LOADING && el.readyState === HTMLMediaElement.HAVE_NOTHING)
				return;
			retried = true;
			const at = roomSec(now);
			// A load ends a seek in flight with no `seeked`.
			landing = false;
			el.load();
			seek(at);
			play();
		}, STALL_RETRY_MS);
		failTimer = setTimeout(fail, STALL_FAIL_MS);
	}

	function onPlaying(): void {
		clearStall();
		stopUnlockWait();
		retried = false;
		// Playing again, the song took back its `failed` (#4629's relink): nothing is said again under a later move.
		said = null;
		hooks.onStop?.(null);
		clock.play(el.currentTime);
		run(true);
		clearTimeout(clearTimer);
		clearTimer = setTimeout(() => setSlow(false), SLOW_CLEAR_MS);
		report('playing');
	}

	function onSeeked(): void {
		landing = false;
		if (!el.paused) clock.play(el.currentTime);
		else if (clock.songSec() !== el.currentTime) {
			clock.hold(el.currentTime);
			clock.pause();
		}
		hooks.onSeek();
	}

	const listen: [string, () => void][] = [
		// Where the room is now, not where it was when the seek was asked: core's time may have moved since (a pong).
		['loadedmetadata', () => pending !== null && ((el.currentTime = now ? roomSec(now) : pending), (pending = null))],
		['playing', onPlaying],
		['waiting', onWaiting],
		// `stalled` is the fetch, not the song: while the buffer still holds audio the song plays on, so it counts
		// only once the element has run out (`waiting` covers a real stop).
		['stalled', () => el.readyState < HTMLMediaElement.HAVE_FUTURE_DATA && onWaiting()],
		// Paused too: the clock stands at the new place (the lyrics and the elapsed time with it), still paused, so
		// the screen may sleep as after any pause (TV-45).
		['seeking', () => (landing = true)],
		['seeked', onSeeked],
		// The room's pause, once its audio has stopped: where it really did, which core paused a report or so before
		// (#3586). Not a pause the room didn't ask for (a stop, the song's end).
		['pause', () => (clock.pause(), run(false), now?.state === 'paused' && report('paused'))],
		// Reported before the clock stops, so `ended` carries the song's real end, not 0.
		['ended', playedOut],
		['error', fail],
		// ~4 Hz from the element itself, not from a frame loop: the room's playhead (00 §12). Not the one a seek fires just
		// before its `seeked`, which reads the clock still at the old place under the seek's `headRev` (#4650).
		['timeupdate', () => !el.paused && !landing && report('playing')]
	];
	const hear = (e: HTMLAudioElement) => listen.forEach(([type, fn]) => e.addEventListener(type, fn));
	const unhear = (e: HTMLAudioElement) => listen.forEach(([type, fn]) => e.removeEventListener(type, fn));
	hear(el);

	/** An element's own gain into the graph, captured on first use. */
	function inputOf(e: HTMLAudioElement): GainNode {
		let own = inputs.get(e);
		if (!own && graph) {
			own = graph.ctx.createGain();
			own.connect(graph.splitter);
			graph.ctx.createMediaElementSource(e).connect(own);
			inputs.set(e, own);
		}
		return own!;
	}

	/** #5645: a made key's file coming in on the spare element while the room hears the old one, under the same turn. */
	type Swap = { src: string; into: HTMLAudioElement; drop: () => void } & Pick<TvNow, 'turnId' | 'headRev'>;
	let swap: Swap | null = null;
	/** The turn `loaded` belongs to: a new file under the same turn mid-song is a key's file, swapped without a gap. */
	let loadedTurn: string | null = null;
	/** A file whose swap gave up: it is loaded the plain way. */
	let plainly: string | null = null;

	function cancelSwap(): void {
		swap?.drop();
		swap = null;
	}

	/** #5645: a TV that can't shift live hears a key set mid-song once a worker has made it, as a new file. The spare
	 *  element loads it at the room's playhead and starts under the old one; the two fade across over SWAP_FADE_MS and
	 *  trade places, so the song never stops and the clock and the lyrics keep running. Not playing by SWAP_GIVE_UP_MS
	 *  (a slow or broken file): it is loaded the plain way, where the stall watchdog has it. */
	function startSwap(src: string, { turnId, headRev }: Pick<TvNow, 'turnId' | 'headRev'>): void {
		const into = (spare ??= Object.assign(new Audio(), { preload: 'auto' }));
		const gIn = inputOf(into);
		const gOut = inputs.get(el)!;
		gIn.gain.value = 0;
		const timers: ReturnType<typeof setTimeout>[] = [];
		const onMeta = () => now && (into.currentTime = roomSec(now));
		const onReady = () => void into.play().catch(() => {});
		const onPlaying = () => {
			const t = graph!.ctx.currentTime;
			gOut.gain.setValueAtTime(1, t);
			gOut.gain.linearRampToValueAtTime(0, t + SWAP_FADE_MS / 1000);
			gIn.gain.setValueAtTime(0, t);
			gIn.gain.linearRampToValueAtTime(1, t + SWAP_FADE_MS / 1000);
			timers.push(setTimeout(land, SWAP_FADE_MS));
		};
		const off = () => {
			timers.forEach(clearTimeout);
			into.removeEventListener('loadedmetadata', onMeta);
			into.removeEventListener('canplay', onReady);
			into.removeEventListener('playing', onPlaying);
		};
		const land = () => {
			off();
			swap = null;
			const old = el;
			unhear(old);
			old.pause();
			old.removeAttribute('src');
			old.load();
			gOut.gain.cancelScheduledValues(0);
			gOut.gain.value = 1;
			spare = old;
			el = into;
			hear(el);
			loaded = src;
			clock.play(el.currentTime);
			hooks.onSeek();
		};
		into.addEventListener('loadedmetadata', onMeta);
		into.addEventListener('canplay', onReady, { once: true });
		into.addEventListener('playing', onPlaying, { once: true });
		timers.push(
			setTimeout(() => {
				cancelSwap();
				plainly = src;
				if (now) void api.update({ ...now });
			}, SWAP_GIVE_UP_MS)
		);
		swap = {
			src,
			turnId,
			headRev,
			into,
			drop: () => {
				off();
				into.pause();
				into.removeAttribute('src');
				into.load();
				gIn.gain.cancelScheduledValues(0);
				gIn.gain.value = 0;
				gOut.gain.cancelScheduledValues(0);
				gOut.gain.value = 1;
			}
		};
		into.src = src;
	}

	const api = {
		/** Builds the graph ahead of the first song (#3077); `update` plays. Once per page, like `update`'s own build. */
		prepare: build,
		/** The turn the player is on, null when it has none. */
		turnId: (): string | null => now?.turnId ?? null,
		/** The room's `now`, on every change of it. */
		async update(next: TvNow | null): Promise<void> {
			now = next;
			if (!next) {
				cancelSwap();
				el.pause();
				clock.stop();
				clearStall();
				setSlow(false);
				return;
			}
			await build();
			// A newer `update` (a stop, another song) came in while the graph was built: it wins.
			if (now !== next) return;
			if (said && said.turnId === next.turnId && said.headRev !== next.headRev) {
				// A move since the turn's last word: to a new place (a Restart, a seek: #4419's rule), the song goes there;
				// to none (a pause, a resume), the word stands and is said again under it.
				// shortcut: #4226's re-anchor on a report from just before the end reads as a new place, so the song replays
				// its last fraction of a second and ends again; core would need to mark re-anchors as no place to upgrade.
				if (next.state === under?.state) said = ended = null;
				else report(said.status);
			}
			// A frame that still names the song this element played out (a redial's snapshot before core heard its end, a
			// stale `tv.now`) never starts it again: the end is on its way, and the room moves on.
			if (next.turnId === ended) {
				under = { headRev: next.headRev, state: next.state };
				return;
			}
			ended = null;
			// A graph built ahead (T-03's `prepare`) may sit on a context the browser suspended (no gesture yet):
			// asking for it again resumes it, as building it here did.
			clock.context();
			const src = srcOf(next);
			const at = roomSec(next);
			// A swap goes on only while the room plays on under the same turn, towards the same file, from the same place: a
			// move starts it again where the room went.
			if (
				swap &&
				(swap.src !== src || swap.turnId !== next.turnId || swap.headRev !== next.headRev || next.state !== 'playing')
			)
				cancelSwap();
			const crosses =
				!swap &&
				src !== loaded &&
				src !== plainly &&
				loaded !== '' &&
				loadedTurn === next.turnId &&
				next.state === 'playing' &&
				!el.paused &&
				!stuck;
			if (crosses) startSwap(src, next);
			if (!swap) loadedTurn = next.turnId;
			if (src !== loaded && !swap) {
				loaded = src;
				landing = false;
				el.src = src;
				seek(at);
				// Until the room hears it, the clock stands still at the room's playhead, not 0: a TV loaded mid-song with
				// no sound yet still shows that moment (#2890), and a song replacing one still playing doesn't run its
				// progress before its sound starts.
				clock.hold(at);
				run(false);
			} else if (!swap) {
				// A seek or a restart goes to its place however near; a pause or a resume moves the playhead too, but where
				// the audio stopped is the TV's own word (#3586), so it keeps the drift rule. Mid-swap the file going away
				// plays on where it is; the one coming in starts at the room's playhead.
				const moved = next.headRev !== under?.headRev && next.state === under?.state;
				if (seekPlan(el.currentTime, at, moved)) seek(at);
			}
			under = { headRev: next.headRev, state: next.state };
			apply();
			// A pause isn't a stall (the watchdog never counts one, player.ts): one mid-stall drops its timers, so nothing
			// reloads the song or reports it failed while the room is paused (#3885). The resume starts the watch again.
			// A song still in its intro never plays either, even with the stage up under it (#5352, #5353).
			if (next.state === 'paused' || next.state === 'intro') {
				clearStall();
				setSlow(false);
				retried = false;
				el.pause();
			}
			// A refused play() (no gesture yet) waits for the context to run (`play`, #4505); while nothing has unlocked
			// the page, T-07 is the screen (#2117).
			else if (el.paused) {
				play();
				// Asked to play with nothing to play yet: the watchdog starts now, not when the browser gets round to a
				// `stalled` (about 3 s on a first fetch that hangs). `playing` clears it as usual.
				if (el.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) onWaiting();
			}
		},
		/** Core's time moved under us (a pong changed the offset): back to the room's playhead if the song is off it. */
		resync(): void {
			if (!now || !loaded || now.state === 'paused' || now.state === 'intro') return;
			const at = roomSec(now);
			if (seekPlan(el.currentTime, at)) seek(at);
		},
		/** The socket is open again (or the network is back). A song stopped since, mid-watch or failed, is loaded again at
		 *  the room's playhead and watched afresh: a stall that outlasts `STALL_FAIL_MS` with the link up is the song's,
		 *  and is reported then (#4629). A song playing is left alone. */
		relinked(): void {
			// A seek still landing before Catching up is no stop (`onWaiting`): its own watch goes on, and a reload would
			// restart it.
			if (!stuck || (landing && !slow) || !now || held()) return;
			clearStall();
			retried = true;
			landing = false;
			el.load();
			seek(roomSec(now));
			play();
			onWaiting();
		},
		destroy(): void {
			cancelSwap();
			clearStall();
			stopUnlockWait();
			clearTimeout(clearTimer);
			keys.stop();
			unhear(el);
			el.pause();
		}
	};
	return api;
}
