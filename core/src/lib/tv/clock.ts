// TV-32 to TV-35, TV-45 (04 §5): the TV's one AudioContext and the song clock that lyrics, progress and the
// visualizer read, never an `<audio>` element's `currentTime`. It keeps playhead-sync's jump rule, audio-latency's hint
// and delay and wake-lock's lock behind one module. See docs/FRONTEND.md#the-tvs-audio-clock-tvf-004.
import { audioLatencyHint, outputDelaySec } from './audio-latency';
import { tvHints } from './debug';
import { seekPlan } from './playhead-sync';
import { keepScreenAwake } from './wake-lock';

type Ctx = Pick<AudioContext, 'currentTime' | 'baseLatency' | 'outputLatency' | 'state' | 'resume' | 'suspend'>;

export interface ClockDeps<C extends Ctx = Ctx> {
	newContext: (o: AudioContextOptions) => C;
	/** Takes the screen wake lock; returns its release, or nothing where there is no Wake Lock API. */
	awake: () => (() => void) | undefined;
	setTimeout: (fn: () => void, ms: number) => unknown;
	clearTimeout: (id: unknown) => void;
}

/** TV-45: a pause this long lets the screen sleep again. */
export const PAUSE_RELEASE_MS = 60_000;

const browser: ClockDeps<AudioContext> = {
	newContext: (o) => new AudioContext(o),
	awake: keepScreenAwake,
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>)
};

/** TV-32: 'playback' always; `?audioLatency=` (#1768) still wins, for a TV that needs another buffer, and the Android
 *  shell's debug build's `dbg.latencyHint` (#2204) over both. */
export function latencyHintNow(): AudioContextLatencyCategory | number {
	return (
		tvHints().latencyHint ??
		audioLatencyHint(globalThis.location?.search ?? '', globalThis.navigator?.userAgent ?? '') ??
		'playback'
	);
}

/** A clock; the page keeps one (`audioClock`), so every song shares its context (TV-32). With no `deps` it is the
 *  browser's, and `context()` is a real AudioContext (T-08's tone plays through it). */
export function createClock<C extends Ctx = AudioContext>(given?: ClockDeps<C>) {
	const deps = given ?? (browser as unknown as ClockDeps<C>);
	let ctx: C | null = null;
	// The song was at `at` when the context's raw `currentTime` read `since`; the room hears it `delay` later.
	let at = 0;
	let since = 0;
	let playing = false;
	let release: (() => void) | undefined;
	let idle: unknown = null;
	let key = 0;
	// TV-43: the page is hidden (`hidden` until `shown`).
	let away = false;

	/** The one AudioContext: made on the first song (or T-07's tap), resumed after, never remade per song. UI sounds
	 *  (the T-08 tone, the chime) play through it too (TV-35). */
	function context(): C {
		if (!ctx || ctx.state === 'closed') {
			// A new context's time starts at 0: a song playing on carries its position over, read off the closed one.
			if (ctx && playing) at = songSec();
			ctx = deps.newContext({ latencyHint: latencyHintNow() });
			since = ctx.currentTime;
		}
		if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
		return ctx;
	}

	// #2546: the pitch worklet's own delay, the same at every key (#4274); 0 with no worklet in the path.
	let shifterSec = 0;

	/** TV-33: what the room hears now, `currentTime − outputLatency − baseLatency`, less the shifter's delay (a missing
	 *  one counts as 0). */
	const heard = (): number => (ctx ? ctx.currentTime - outputDelaySec(ctx) - shifterSec : 0);

	function stopIdle(): void {
		if (idle !== null) deps.clearTimeout(idle);
		idle = null;
	}
	function wake(on: boolean): void {
		stopIdle();
		if (on) release ??= deps.awake();
		else {
			release?.();
			release = undefined;
		}
	}

	/** TV-43, #3585: a hidden page with no song playing lets its context sleep; under a song it never does. */
	function rest(): void {
		if (away && !playing && ctx?.state === 'running') void ctx.suspend().catch(() => {});
	}

	/** The song's position in seconds, the one clock the screen reads: it holds at `at` until the room hears the
	 *  start, then stays the output delay behind the context. */
	function songSec(): number {
		return playing ? at + Math.max(0, heard() - since) : at;
	}

	return {
		context,
		/** The context if one was made, without making or resuming it (#2204's snapshot reads it). */
		peek: (): C | null => ctx,
		songSec,
		get playing() {
			return playing;
		},
		/** A song plays from `fromSec` (its start, a cold mount mid-song), or on from where it paused. The screen stays
		 *  awake. */
		play(fromSec: number = at): void {
			const c = context();
			// Hidden, a suspend may still be on its way (its state still `running`): the resume queues after it.
			if (away) void c.resume().catch(() => {});
			at = Math.max(0, fromSec);
			since = c.currentTime;
			playing = true;
			wake(true);
		},
		/** Paused: the clock holds; after a minute the screen may sleep (TV-45). Hidden, the context sleeps now. */
		pause(): void {
			at = songSec();
			playing = false;
			stopIdle();
			idle = deps.setTimeout(() => wake(false), PAUSE_RELEASE_MS);
			rest();
		},
		/** The song is over (ended, skipped, between songs): the lock goes at once. The context stays, and sleeps if
		 *  the page is hidden. The clock holds where the song stopped: at 0 the stage, still up until T-03, lit the
		 *  first line again for a frame (#6086). The next song starts from its own `play` or `hold`. */
		stop(): void {
			at = songSec();
			playing = false;
			wake(false);
			rest();
		},
		/** A new song is loading: the clock stands still at the room's playhead until `play` (the room hears it), even
		 *  if the song before was still running. The screen stays awake: the stage is up. */
		hold(sec: number): void {
			at = Math.max(0, sec);
			playing = false;
			stopIdle();
		},
		/** The room's reported position: the clock jumps only on a real jump or a restart to 0 (playhead-sync).
		 *  Returns whether it moved. */
		sync(reportedSec: number): boolean {
			if (!seekPlan(songSec(), reportedSec)) return false;
			at = reportedSec;
			since = context().currentTime;
			return true;
		},
		/** TV-43: the page hid. The lock goes; the context suspends only while no song plays, since the song plays
		 *  through it and the room still hears it with the tab in the background (#3585). A song that starts while
		 *  hidden resumes it; one that ends or pauses while hidden suspends it then (`pause`, `stop`). */
		hidden(): void {
			away = true;
			stopIdle();
			release?.();
			release = undefined;
			rest();
		},
		/** TV-43, TV-45: the page is back. A context made before resumes; a song still playing takes the lock again. */
		shown(): void {
			away = false;
			if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
			if (playing) wake(true);
		},
		/** TV-34: the screen shows a new key at once; the audio follows when its graph has it (up to 150 ms). */
		get key() {
			return key;
		},
		setKey(semitones: number): void {
			key = semitones;
		},
		/** #2546: the shifter delays the audio by `sec` (#4274: at every key); the clock follows what the room hears. */
		shifted(sec: number): void {
			shifterSec = Number.isFinite(sec) && sec > 0 ? sec : 0;
		}
	};
}

/** The new TV page's one clock (TV-32). It makes no AudioContext until a song (or T-07's tap) asks for one. */
export const audioClock = createClock();
