// Browser-side pitch shifter for the TV stage — changes PITCH without changing TEMPO. A time-domain SOLA shifter
// that resamples by the pitch ratio and time-stretches by the inverse through overlapping Hann-windowed grains.
// Hand-written because soundtouchjs (LGPL) and rubberband (GPL/commercial) are both unusable here.
//
// THE TRAP THE WHOLE LIFECYCLE IS SHAPED BY: a MediaElementAudioSourceNode is a PERMANENT capture, and a context
// built without user activation stays suspended, so getting the order wrong costs the room ALL its audio rather
// than just the shift. See docs/FRONTEND.md#the-pitch-shift-worklet.
import { outputDelaySec, tvAudioContextOptions } from './audio-latency';

// Playback-speed ratio for a semitone shift. Returns EXACTLY 1 at 0, so every "ratio === 1 means bypass" check is
// bit-exact rather than a 0.9999999 that keeps the graph doing needless work.
export function semitonesToRatio(semitones: number): number {
	if (!Number.isFinite(semitones) || semitones === 0) return 1;
	return Math.pow(2, semitones / 12);
}

/** Is this shift audible, i.e. does it need the graph at all? Exactly 0 (or non-finite) -> no. */
export function needsShift(semitones: number): boolean {
	return semitonesToRatio(semitones) !== 1;
}

// How far AHEAD of the grain's start the resampling read reaches: a grain at input `p` reads `p + k * ratio`, so
// input out to `p + grainSize * ratio` must exist first. The analysis hop EQUALS the synthesis hop here — scaling it
// by `ratio` too applies the tempo correction twice and the read pointer diverges without bound.
export function grainLookahead(grainSize: number, ratio: number): number {
	return Math.ceil(grainSize * ratio);
}

// How far the SOLA alignment search may move the read point. Must cover one period of the lowest tone worth
// aligning — 256 samples reaches ~94 Hz at 48 kHz — or a steady tone can arrive in antiphase.
export const ALIGN_SEARCH = 256;

// #4274: the worklet delays the song by this many samples at EVERY key, key 0 included, so a key change neither
// repeats nor skips any of it. It's the slowest key's own delay (+7, ~1777 samples) with a little to spare.
export const SHIFTER_DELAY = 1800;

/** How late the shifted audio comes out at `ratio` with the read pointer at the minimum lag. Fit to the energy
 *  centroid of a burst through the worklet (#2546). shortcut: an empirical fit; re-measure it when the grain, the hop
 *  or the search change (pitch-shift-splice.test.ts fails then). The worklet has its own copy. */
function ownDelay(ratio: number): number {
	return Math.min(1130 + 540 * ratio, 1500 + 185 * ratio);
}

// The lag to hold the read pointer behind the write pointer: a grain's resampled span, the search, and one hop of
// slack, so nothing reads past the newest input; then as much again as brings this key's delay to `SHIFTER_DELAY`.
export function readLag(grainSize: number, synthesisHopSamples: number, ratio: number): number {
	const least = grainLookahead(grainSize, ratio) + ALIGN_SEARCH + synthesisHopSamples;
	return least + Math.max(0, Math.round(SHIFTER_DELAY - ownDelay(ratio)));
}

/** How late the room hears the song through the worklet: the same at every key (#4274). */
export function shifterDelaySec(rate: number): number {
	return rate > 0 ? SHIFTER_DELAY / rate : 0;
}

// The OLA processor as a source string, Blob-URL'd into `audioWorklet.addModule`. A worklet cannot import app
// modules, so the loop, the window, the hop and the lerp are written out here.
export const PITCH_WORKLET_SOURCE = /* js */ `
const GRAIN = 1024;         // grain size in samples
const OVERLAP = 4;          // 75% overlap -> windows^2 sum to a constant
const SYNTH_HOP = GRAIN / OVERLAP;
// The UI clamps the shift to +/-7 semitones, so the fastest read is 2^(7/12) ~= 1.4983. The ring is sized from
// THIS bound, so widening the clamp trips the assertion below rather than reading past the ring and aliasing.
const MAX_RATIO = 1.5;
// SEARCH covers one period down to ~94 Hz at 48 kHz; CORR_LEN is the overlap region the new grain must agree
// with, read every CORR_TAP-th sample. Coarse (stride CORR_STEP) then fine around the winner: 82 candidates.
// The search is most of a grain's cost, and a low-end TV box's audio thread has little to spare (#2546). A shorter
// CORR_LEN is cheaper still but picks a markedly worse offset. Stride 16 was enough while each offset was absorbed
// into the pointer; with offsets taken from the nominal pointer the winner sits nearer the edges, and 16 missed it.
const SEARCH = 256;
const CORR_LEN = 200;
const CORR_STEP = 8;
const CORR_TAP = 4;
// Must hold a grain's whole resampled span, the search range, the lag behind the write head and a render block,
// so a ring wrap can never overwrite a sample still to be read.
const HIST = 4096;
// #4274: the delay at every key, in samples. Key 0 plays its input this late, and each key's read lag adds to its own
// delay (OWN_DELAY, the fit shifterDelaySec's file explains) until it is this late too.
const DELAY = ${SHIFTER_DELAY};
// Into and out of key 0, the delayed input and the shifted output cross over this many samples (~5 ms).
const FADE = 256;
// #2546: a grain's first SPLIT samples are laid when it starts, the rest at the start of the next render quantum, so
// a grain's work spans both quanta of its hop instead of one doing it all. At least a quantum (128), since those are
// played before the rest is laid; at most a hop, so the next grain's search reads a finished accumulator.
const SPLIT = 128;
function ownDelay(r) {
	return Math.min(1130 + 540 * r, 1500 + 185 * r);
}
function lagFor(r) {
	return Math.ceil(GRAIN * r) + SEARCH + SYNTH_HOP + Math.max(0, Math.round(DELAY - ownDelay(r)));
}
const LONGEST = Math.max(lagFor(MAX_RATIO), lagFor(1 / MAX_RATIO), DELAY);
if (HIST < LONGEST + SEARCH + 2 * SYNTH_HOP) throw new Error('pitch-shift: HIST too small');

function hann(n) {
	const w = new Float32Array(n);
	for (let i = 0; i < n; i++) w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / n));
	return w;
}
const WINDOW = hann(GRAIN);

class PitchShiftProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.ratio = 1;
		// The ratio the grains run at, 1 while they don't: going back to key 0, they run on at the last key while the
		// delayed input fades in over them. fade counts that crossover, FADE meaning all shifted (#4274).
		this.ola = 1;
		this.fade = 0;
		// THE TIMELINE IS SHARED ACROSS CHANNELS — one read pointer, one write head, one grain schedule. A mix's four
		// channels are one file and must stay sample-locked; per-channel pointers let each SOLA search pick a
		// different offset, and the guide drifts off the instrumental at every non-zero shift.
		this.readPos = 0;      // fractional read pointer on the continuous input timeline (all channels)
		this.writePos = 0;     // absolute input samples written so far (all channels advance 1:1)
		this.anchored = false; // has readPos been tied to writePos yet?
		this.outHead = 0;      // how many finished output samples are queued in each channel's outAcc
		this.sinceGrain = 0;   // output samples emitted since the last grain was laid down
		// The last grain's rest, still to lay (#2546): from its SPLIT-th sample on, at the base, ratio, output head and
		// channel count it started with. -1: none.
		this.tailFrom = -1;
		this.tailBase = 0;
		this.tailOla = 1;
		this.tailHead = 0;
		this.tailCh = 0;
		// Per-channel state holds only CONTENT — the history ring and the output accumulator. Sharing THOSE is the
		// cross-talk failure: the guide pair carries the instrumental's audio.
		this.chan = [];
		// The channels' SUM, which is all the alignment search reads: one correlation instead of one per channel.
		this.mono = { hist: new Float32Array(HIST), outAcc: new Float32Array(GRAIN * 2) };
		this.port.onmessage = (e) => {
			if (e.data && typeof e.data.ratio === 'number' && isFinite(e.data.ratio)) {
				const r = e.data.ratio <= 0 ? 1 : Math.min(e.data.ratio, MAX_RATIO);
				this.ratio = r;
					// A new key re-anchors at its own lag, which holds the same delay, so the song's timeline stays put and
					// the grains' overlap crosses the old key into the new. Key 0 keeps the grains going until the fade ends.
				if (r !== 1 && r !== this.ola) {
					this.ola = r;
					this.anchored = false;
				}
			}
		};
	}

	dropTails() {
		for (const s of this.chan) {
			s.outAcc.fill(0);
			s.outNorm.fill(0);
		}
		this.mono.outAcc.fill(0);
		this.outHead = 0;
		this.sinceGrain = 0;
		this.tailFrom = -1;
	}

	// The last grain's rest. Before the quantum's input is written, so it reads the ring exactly as the grain's start did.
	layTail() {
		if (this.tailFrom < 0) return;
		const from = this.tailFrom;
		this.tailFrom = -1;
		this.lay(this.tailBase, this.tailOla, this.tailHead, this.tailCh, from, GRAIN);
	}

	// Windowed, resampled grain samples k0..k1 into every channel's accumulator and the sum's. Computed once per k and
	// reused, which is what keeps the channels sample-locked.
	lay(base, ola, head, channels, k0, k1) {
		const accLen = this.chan[0].outAcc.length;
		const writePos = this.writePos;
		const monoAcc = this.mono.outAcc;
		for (let k = k0; k < k1; k++) {
			const rp = base + k * ola;        // resample: this is where the pitch changes
			const idx = Math.floor(rp);
			const frac = rp - idx;
			const w = WINDOW[k];
			const oi = (head + k) % accLen;
			const inRange = idx >= 0 && idx + 1 < writePos && idx >= writePos - HIST;
			let sum = 0;
			for (let c = 0; c < channels; c++) {
				const s = this.chan[c];
				const h = s.hist;
				const a = inRange ? h[idx % HIST] : this.histSample(s, idx);
				const b = inRange ? h[(idx + 1) % HIST] : this.histSample(s, idx + 1);
				const v = a * (1 - frac) + b * frac;
				s.outAcc[oi] += v * w;
				s.outNorm[oi] += w;
				sum += v;
			}
			monoAcc[oi] += sum * w;
		}
	}

	ensure(ch) {
		while (this.chan.length < ch) {
			this.chan.push({
				hist: new Float32Array(HIST),
					// Normalised by sum(WINDOW), NOT sum(WINDOW^2): with SOLA the grains reinforce, so sum(w) is unity
					// gain. sum(w^2) is the incoherent-overlap form and overshoots by 1.33x, clipping.
				outAcc: new Float32Array(GRAIN * 2),
				outNorm: new Float32Array(GRAIN * 2)
			});
		}
	}

	process(inputs, outputs) {
		const input = inputs[0];
		const output = outputs[0];
		if (!output || output.length === 0) return true;
		const frames = output[0].length;
		const channels = output.length;
		this.ensure(channels);
		this.layTail();

			// A missing input channel is silence rather than a dropped block, which would click.
		const monoHist = this.mono.hist;
		for (let i = 0; i < frames; i++) {
			const abs = this.writePos % HIST;
			let sum = 0;
			for (let c = 0; c < channels; c++) {
				const inCh = input && input[c] ? input[c] : null;
				const v = inCh ? inCh[i] : 0;
				this.chan[c].hist[abs] = v;
				sum += v;
			}
			monoHist[abs] = sum;
			this.writePos++;
		}

			// Key 0: the input DELAY samples late, bit-exact, so the song is where it is at every other key (#4274).
		const first = this.writePos - frames - DELAY;
		if (this.ola === 1) {
			for (let c = 0; c < channels; c++) {
				const h = this.chan[c].hist;
				const o = output[c];
				for (let i = 0; i < frames; i++) o[i] = first + i >= 0 ? h[(first + i) % HIST] : 0;
			}
			return true;
		}

		const need = lagFor(this.ola);
		const step = this.ratio === 1 ? -1 : 1;

		for (let i = 0; i < frames; i++) {
				// A quantum longer than SPLIT reaches the last grain's rest before the next quantum does: lay it first.
			if (this.tailFrom >= 0 && this.outHead - this.tailHead >= this.tailFrom) this.layTail();
				// On EVERY channel at once from the SAME read position, or the four channels drift.
			if (this.sinceGrain <= 0) {
					// ANCHOR TO THE WRITE HEAD. The pitch change lives in the intra-grain stride (k * ratio), NOT the hop, so
					// the pointer holds a fixed distance behind the newest input; a ratio-scaled hop diverges without bound —
					// silence going up, aliasing going down. The BAND stops an ordinary block boundary re-anchoring, which
					// would break grain continuity and click.
				const lag = this.writePos - this.readPos;
				if (!this.anchored || lag < need || lag > need + GRAIN) {
					this.readPos = this.writePos - need;
					this.anchored = true;
				}

					// SOLA: place the grain where it REINFORCES the accumulator, or a steady tone comb-filters itself (measured
					// RMS on a unit sine swung 0.055 to 0.695 on frequency and ratio alone). ONE OFFSET FOR ALL CHANNELS —
					// it is searched on the channels' sum, because a per-channel winner drifts the pairs apart.
				let best = 0;
				if (this.outHead >= SYNTH_HOP) {
					best = this.align(CORR_STEP);
					best = this.align(1, best);
				}
				const base = this.readPos + best;
				this.lay(base, this.ola, this.outHead, channels, 0, SPLIT);
				this.tailFrom = SPLIT;
				this.tailBase = base;
				this.tailOla = this.ola;
				this.tailHead = this.outHead;
				this.tailCh = channels;
					// From the NOMINAL pointer, not the chosen base: a grain's natural offset is about SYNTH_HOP * (1 - ratio),
					// so absorbing it drifted the pointer out of the band, and it hard re-anchored by up to a grain tens of
					// times a second (#2546). Each offset now stays within the search (±SEARCH), never a grain's jump.
				this.readPos += SYNTH_HOP;                    // analysis hop == synthesis hop
				this.sinceGrain += SYNTH_HOP;
			}
			const oi = this.outHead % this.chan[0].outAcc.length;
				// The crossover: the delayed input and the shifted output are the same moment of the song, so a straight
				// line between them neither dips nor doubles it.
			this.fade = Math.max(0, Math.min(FADE, this.fade + step));
			const wet = this.fade / FADE;
			const at = first + i;
			for (let c = 0; c < channels; c++) {
				const s = this.chan[c];
				const norm = s.outNorm[oi];
				const shifted = norm > 1e-6 ? s.outAcc[oi] / norm : 0;
				const dry = at >= 0 ? s.hist[at % HIST] : 0;
				output[c][i] = wet === 1 ? shifted : wet === 0 ? dry : dry + wet * (shifted - dry);
				s.outAcc[oi] = 0;
				s.outNorm[oi] = 0;
			}
			this.mono.outAcc[oi] = 0;
			this.outHead++;
			this.sinceGrain--;
		}
			// Back at key 0 once the fade is out: drop the queued grains, or the next key replays their tails (#2546), and
			// re-anchor then rather than resume a stale pointer.
		if (this.ratio === 1 && this.fade === 0) {
			this.dropTails();
			this.ola = 1;
			this.anchored = false;
		}
		return true;
	}

		// Best offset by cross-correlation against the accumulator, normalised by the candidate's energy so a loud
		// candidate cannot win on level alone. On the channels' SUM, for one SHARED read pointer.
	align(stride, around) {
		const lo = around === undefined ? -SEARCH : Math.max(-SEARCH, around - CORR_STEP);
		const hi = around === undefined ? SEARCH : Math.min(SEARCH, around + CORR_STEP);
		let bestOff = around === undefined ? 0 : around;
		let bestScore = -Infinity;
			// Hoisted ONCE: a property chain in the innermost loop made the search ~10x slower, and a worklet must
			// finish inside one render quantum. Every channel's outNorm is the same, so channel 0's serves the sum.
		const mono = this.mono;
		const hist = mono.hist;
		const outAcc = mono.outAcc;
		const outNorm = this.chan[0].outNorm;
		const accLen = outAcc.length;
		const writePos = this.writePos;
		for (let off = lo; off <= hi; off += stride) {
			let dot = 0;
			let energy = 0;
			for (let k = 0; k < CORR_LEN; k += CORR_TAP) {
				const oi = (this.outHead + k) % accLen;
				const n = outNorm[oi];
				if (n <= 1e-6) continue;
				const have = outAcc[oi] / n;
				const rp = this.readPos + off + k * this.ola;
				const idx = Math.floor(rp);
				const frac = rp - idx;
				const inRange = idx >= 0 && idx + 1 < writePos && idx >= writePos - HIST;
				const a = inRange ? hist[idx % HIST] : this.histSample(mono, idx);
				const b = inRange ? hist[(idx + 1) % HIST] : this.histSample(mono, idx + 1);
				const cand = a * (1 - frac) + b * frac;
				dot += have * cand;
				energy += cand * cand;
			}
			const score = energy > 1e-9 ? dot / Math.sqrt(energy) : 0;
			if (score > bestScore) {
				bestScore = score;
				bestOff = off;
			}
		}
		return bestOff;
	}

		// Out of range returns 0, NOT a wrapped neighbour, because a wrapped read is unrelated audio. This is
		// deliberately not an edge-clamping interpolator and must not be unified into one.
	histSample(s, absIdx) {
		if (absIdx < 0) return 0;
		if (absIdx >= this.writePos) return 0;
		if (absIdx < this.writePos - HIST) return 0;
		return s.hist[absIdx % HIST];
	}
}

registerProcessor('encore-pitch-shift', PitchShiftProcessor);
`;

// How long AudioContext.resume() gets to settle before the build reads `state` anyway. This bound exists ONLY to
// escape a promise that never settles at all — on some engines resume() neither resolves nor rejects, and because
// the whole build is awaited by the caller that decides whether to commit a src, that hang costs the room its
// audio permanently instead of degrading to the native output.
//
// DELIBERATELY GENEROUS. A real resume on a gestured context is immediate, so anything short would be measuring
// machine load rather than the browser's answer — and abandoning a resume that WOULD have succeeded is worse than
// the hang, because it closes the context and degrades a room that was about to work. Tried at 2s first and it
// turned a loaded box's slow-but-fine resume into a failure.
//
// MODULE SCOPE, below the worklet source: everything above this line is inside the PITCH_WORKLET_SOURCE template
// literal, so a const declared up there becomes worklet TEXT, and a backtick in its comment ends the string.
const RESUME_SETTLE_MS = 10_000;
// The worklet load is bounded the same way and as generously (#1293): its Blob URL is local, so only a stuck browser
// takes this long, and a load that never settles otherwise holds a guide-mix song silent forever. Past it, the graph
// builds without shifting, as when `addModule` rejects.
export const WORKLET_LOAD_MS = 10_000;
// How long a ±key change waits for the next press before it reaches the worklet. The key pill does not wait.
export const SHIFT_SETTLE_MS = 100;

// `webkitAudioContext` is not in the DOM lib at all, and the window is read through ONE narrowed view rather than cast
// per name: the stubs the tests install carry `AudioContext` alone, so both names must stay optional.
function audioContextCtor(): typeof AudioContext | undefined {
	const g = window as unknown as {
		AudioContext?: typeof AudioContext;
		webkitAudioContext?: typeof AudioContext;
	};
	return g.AudioContext ?? g.webkitAudioContext;
}

/**
 * Wraps ONE HTMLMediaElement in a lazily-built pitch-shift graph.
 *
 *   setShift(shift): the SOLE ratio entry point, idempotent, and what builds the graph. At shift 0 with no graph
 *     it builds NOTHING, so the audio path stays byte-for-byte the plain element.
 *   ensureRouted(): build NOW, split mode only. Resolving does not mean success — read `isRouted`.
 *   detach(): disconnect on ELEMENT teardown. It cannot restore the pre-WebAudio path, so only ever attach a
 *     graph to an element that lives as long as the graph.
 */
export class PitchShiftGraph {
	private el: HTMLMediaElement;
	private ctx: AudioContext | null = null;
	private source: MediaElementAudioSourceNode | null = null;
	private node: AudioWorkletNode | null = null;
	private gain: GainNode | null = null;
	private moduleUrl: string | null = null;
	private ratio = 1;
	/** Applied IN THE GRAPH, because `HTMLMediaElement.volume` is BYPASSED once the element is captured. */
	private desiredGain = 1;
	// SPLIT MODE — a 4-channel GUIDE MIX, whose two pairs each get their own gain. It lives in THIS class because the
	// capture is ONE PER ELEMENT: a shifter and a splitter cannot each own a graph over the same element.
	private readonly split: boolean;
	private splitter: ChannelSplitterNode | null = null;
	/** Re-merged stereo pairs, kept so `detach` can disconnect them. */
	private mergers: ChannelMergerNode[] = [];
	/** The vocals pair's own level — the guiding-track knob, in split mode. */
	private guideGain: GainNode | null = null;
	// DEFAULTS TO 0, unlike `desiredGain`: the vocals are INSIDE the file the room is playing, so the worst case of a
	// missed `setGuideGain` must be a guide nobody hears, never isolated vocals at full volume.
	private desiredGuideGain = 0;
	/** True once a MediaElementSource is attached — from here the element only outputs via the graph. */
	private routed = false;
	/** True if we tried to build the graph and could not resume — audible-fallback mode. */
	private degraded = false;
	// Can this graph change PITCH at all? False with no `AudioWorklet`, i.e. a non-secure context — the documented LAN
	// deployment, so the NORMAL state there. Kept SEPARATE from `degraded`: such a graph is fully built and still
	// splits the mix and owns both gains, so conflating them hides a working guide or advertises an impossible ±key.
	private canShift = true;
	// Memoised so two concurrent `setShift(non-zero)` calls SHARE one build: otherwise each opens its own context and
	// calls the irreversible capture, the second throws, and a context is stranded. Cleared once settled, so a FAILED
	// attempt stays retryable.
	#building: Promise<void> | null = null;
	// Distinct from `routed`: between the capture and the last connect the element is committed while the graph is
	// unfinished, and closing the context after a capture silences the element permanently.
	#captured = false;
	// Checked after EVERY `await` in `#buildOnce`, so a build in flight when the element is torn down closes its own
	// context instead of routing an orphan nothing holds.
	#disposed = false;

	#workletLoadMs: number;
	#shiftSettleMs: number;
	/** The ratio the worklet last heard, and the one waiting out the settle timer. */
	#sentRatio = 1;
	#settlingRatio = 1;
	#settle: ReturnType<typeof setTimeout> | undefined;

	/** `workletLoadMs` and `shiftSettleMs` are for tests: production always uses the exported bounds. */
	constructor(el: HTMLMediaElement, opts: { split?: boolean; workletLoadMs?: number; shiftSettleMs?: number } = {}) {
		this.el = el;
		this.split = opts.split === true;
		this.#workletLoadMs = opts.workletLoadMs ?? WORKLET_LOAD_MS;
		this.#shiftSettleMs = opts.shiftSettleMs ?? SHIFT_SETTLE_MS;
	}

	// Build NOW — split mode only, because a mix's guiding track does not exist until the splitter runs. Everything
	// else stays LAZY, so keyShift 0 touches no WebAudio. Resolving does NOT mean success: read `isRouted`, because a
	// suspended context leaves the element degraded on its native output.
	async ensureRouted(): Promise<void> {
		if (this.routed) return;
		await this.build();
	}

	/** Build (if needed) and apply the given shift. Safe to call repeatedly with the same value. */
	async setShift(shift: number): Promise<void> {
		const ratio = semitonesToRatio(shift);
		this.ratio = ratio;
		if (!this.routed) {
			// At ratio 1 keep it that way: the audio path is not touched until a real shift is asked for.
			if (ratio === 1) return;
			await this.build();
		}
		this.#applyRatio();
	}

	// A burst of ± presses reaches the worklet as ONE change, so it re-anchors once rather than per press. Ratio 1 goes
	// at once: the bypass is free, and a new song must not start in the last one's key.
	#applyRatio(): void {
		if (!this.node) return;
		const ratio = this.ratio;
		if (ratio === this.#sentRatio || ratio === 1) {
			clearTimeout(this.#settle);
			this.#settle = undefined;
			if (ratio !== this.#sentRatio) this.#sendRatio();
			return;
		}
		if (this.#settle !== undefined && ratio === this.#settlingRatio) return;
		clearTimeout(this.#settle);
		this.#settlingRatio = ratio;
		this.#settle = setTimeout(() => {
			this.#settle = undefined;
			this.#sendRatio();
		}, this.#shiftSettleMs);
	}

	#sendRatio(): void {
		this.node?.port.postMessage({ ratio: this.ratio });
		this.#sentRatio = this.ratio;
	}

	/** Coalesce concurrent callers onto ONE attempt, cleared on settle so a gesture-starved build retries. */
	private build(): Promise<void> {
		if (this.routed) return Promise.resolve();
		if (this.#building) return this.#building;
		const p = this.#buildOnce().finally(() => {
			if (this.#building === p) this.#building = null;
		});
		this.#building = p;
		return p;
	}

	async #buildOnce(): Promise<void> {
		// `degraded` records only that the LAST attempt found no runnable context, and must NOT be terminal or the
		// instrumental never shifts again after one pre-gesture press. A retry is harmless because the irreversible
		// capture stays behind the `state === 'running'` check below.
		if (this.routed) return;
		this.degraded = false;
		try {
			const Ctor = audioContextCtor();
			if (!Ctor) {
				this.degraded = true;
				return;
			}
			this.ctx = new Ctor(tvAudioContextOptions());
			// On a TV wall the gesture may never come, so resume() can reject or stay suspended — and on some
			// engines it does neither: the promise simply NEVER SETTLES. That is the worst of the three, because
			// this whole build is awaited by the caller that decides whether to commit a src, so a hang here costs
			// the room its audio permanently instead of degrading it to the native output. Observed as a context
			// left `suspended` with zero gain nodes and the build never returning.
			//
			// Bounded, so the `state === 'running'` check below always gets to run. A resume that lands late is
			// harmless: it resolves against a context this attempt has already closed, and `degraded` is not
			// terminal, so the next press builds again from scratch.
			await Promise.race([
				this.ctx.resume().catch(() => {}),
				new Promise<void>((resolve) => setTimeout(resolve, RESUME_SETTLE_MS))
			]);
			// Torn down while awaiting: bail BEFORE the capture rather than route a graph nothing holds.
			if (this.#disposed) {
				await this.ctx.close().catch(() => {});
				this.ctx = null;
				return;
			}
			if (this.ctx.state !== 'running') {
				// CRITICAL: do NOT create the MediaElementSource — that permanently steals the element's audio into a
				// dead suspended graph, i.e. total silence.
				await this.ctx.close().catch(() => {});
				this.ctx = null;
				this.degraded = true;
				return;
			}
			// THE WORKLET IS OPTIONAL. `AudioWorklet` is secure-context-only and the documented deployment is plain HTTP
			// on a LAN IP, so dereferencing it unconditionally takes the ENTIRE graph down — including the splitter,
			// which needs no worklet — costing the room its guide as well as ±key.
			if (this.ctx.audioWorklet) {
				const blob = new Blob([PITCH_WORKLET_SOURCE], { type: 'application/javascript' });
				this.moduleUrl = URL.createObjectURL(blob);
				let timer: ReturnType<typeof setTimeout> | undefined;
				try {
					const loaded = await Promise.race([
						this.ctx.audioWorklet.addModule(this.moduleUrl).then(() => true),
						new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), this.#workletLoadMs)))
					]);
					// A load that never settled: the same outcome as a rejection.
					if (!loaded) this.canShift = false;
				} catch {
					// Same outcome as an absent worklet: no shifting, everything downstream still buildable.
					this.canShift = false;
				} finally {
					clearTimeout(timer);
				}
			} else {
				this.canShift = false;
			}
			// `addModule` is the slow step, so this is the window an eager split build lands in.
			if (this.#disposed) {
				await this.ctx.close().catch(() => {});
				this.ctx = null;
				return;
			}

			// NOTHING TO BUILD, AND THE CAPTURE MUST NOT HAPPEN: without a worklet a non-split song gains nothing, and
			// the capture is irreversible and bypasses `volume`, so it would take over the audio path to deliver nothing.
			if (!this.canShift && !this.split) {
				await this.ctx.close().catch(() => {});
				this.ctx = null;
				return;
			}

			// BUILD EVERY NODE BEFORE THE CAPTURE. Anything that CAN THROW must precede the irreversible capture, or a
			// throw leaves the element owned by a source node whose context the `catch` then CLOSES — silence for the
			// life of the page.
			this.node = this.canShift ? new AudioWorkletNode(this.ctx, 'encore-pitch-shift') : null;
			this.gain = this.ctx.createGain();
			this.gain.gain.value = this.desiredGain;
			if (this.split) {
				// source -> splitter(4) -> pair -> merger -> gain -> [shifter] -> speakers. Each pair is re-MERGED to stereo
				// BEFORE its gain, because feeding outputs 0 and 1 into one GainNode SUMS them to mono. WHICH MERGER FEEDS
				// WHICH GAIN IS HALF THE CONTRACT: exchanging them puts the isolated vocals on the gain defaulting to 1.
				// Both gains sum into ONE stereo bus before the shifter: the gains are linear, so it hears the same mix
				// for half the work of shifting four channels, and the guide stays in key with the instrumental.
				this.splitter = this.ctx.createChannelSplitter(4);
				const instMerger = this.ctx.createChannelMerger(2);
				this.splitter.connect(instMerger, 0, 0);
				this.splitter.connect(instMerger, 1, 1);
				const guideMerger = this.ctx.createChannelMerger(2);
				this.splitter.connect(guideMerger, 2, 0);
				this.splitter.connect(guideMerger, 3, 1);
				this.guideGain = this.ctx.createGain();
				// The level set BEFORE the graph existed: the level effect does NOT re-run on construction.
				this.guideGain.gain.value = this.desiredGuideGain;
				const bus: AudioNode = this.node ?? this.ctx.destination;
				instMerger.connect(this.gain).connect(bus);
				guideMerger.connect(this.guideGain).connect(bus);
				this.node?.connect(this.ctx.destination);
				this.mergers = [instMerger, guideMerger];
			} else {
				// The gain stage re-implements the volume knob the capture bypasses.
				this.node?.connect(this.gain).connect(this.ctx.destination);
			}

			// LAST: commit the element. Nothing downstream is left that can throw and strand it.
			this.source = this.ctx.createMediaElementSource(this.el);
			this.#captured = true;
			// The `??` chain is spelled out so a future fourth case cannot connect the source to nothing.
			this.source.connect(this.splitter ?? this.node ?? this.gain);
			this.routed = true;
			this.#sendRatio();
		} catch {
			// BEFORE the capture: close the context, leaving the element audible on its native output. AFTER the capture
			// it must NOT be closed — that silences the element forever — so reconnect the source to the destination.
			if (this.#captured && this.ctx) {
				try {
					this.source?.connect(this.ctx.destination);
					this.routed = true;
				} catch {
					/* nothing further to try; the element is captured either way */
				}
				return;
			}
			if (!this.routed) {
				await this.ctx?.close().catch(() => {});
				this.ctx = null;
				this.degraded = true;
			}
		}
	}

	/** True once audio is flowing through WebAudio. */
	get isRouted(): boolean {
		return this.routed;
	}

	/** Seconds the graph adds after the element's clock; 0 while the element still plays natively. */
	get outputDelaySec(): number {
		return this.routed ? outputDelaySec(this.ctx) : 0;
	}

	// Safe to call unconditionally: remembered in `desiredGain` and applied when the graph is built. Once routed,
	// `volume` is bypassed by the capture, so THIS is the only volume control.
	setGain(level: number): void {
		const g = Math.max(0, Math.min(1, level));
		this.desiredGain = g;
		if (this.gain) this.gain.gain.value = g;
	}

	// The guiding-track knob, split mode only. Separate from `setGain` because one setter taking two levels lets a
	// caller believe it set a guide level on an element with no guide in it.
	setGuideGain(level: number): void {
		const g = Math.max(0, Math.min(1, level));
		this.desiredGuideGain = g;
		if (this.guideGain) this.guideGain.gain.value = g;
	}

	/** True when this graph pulls a 4-channel mix apart — i.e. the guide rides inside the master element. */
	get isSplit(): boolean {
		return this.split;
	}

	// True when ±key can actually change the pitch — the ONE thing to read before offering a transpose control,
	// because a UI showing `Key · +2` while this is false tells the room something untrue.
	get isShiftable(): boolean {
		return this.canShift;
	}

	/** True if we tried and could not run a context — playback is audible but unshifted. */
	get isDegraded(): boolean {
		return this.degraded;
	}

	// Release the context when the ELEMENT is torn down. It CANNOT restore the native output — the capture is
	// permanent — so only ever attach a graph to an element that lives as long as it.
	detach(): void {
		// BEFORE the disconnects, so a build resuming from an await in the same tick abandons itself.
		this.#disposed = true;
		clearTimeout(this.#settle);
		this.#settle = undefined;
		try {
			this.node?.disconnect();
			this.source?.disconnect();
			this.gain?.disconnect();
			// The split stage too, or the splitter and both mergers hold references into a closed context.
			this.splitter?.disconnect();
			for (const m of this.mergers) m.disconnect();
			this.guideGain?.disconnect();
		} catch {
			/* disconnect on an already-dead node throws; ignore */
		}
		if (this.moduleUrl) {
			URL.revokeObjectURL(this.moduleUrl);
			this.moduleUrl = null;
		}
		this.ctx?.close().catch(() => {});
		this.ctx = null;
		this.node = null;
		this.source = null;
		this.gain = null;
		this.splitter = null;
		this.mergers = [];
		this.guideGain = null;
		// routed stays true: the element is still (permanently) captured. Do not pretend otherwise.
	}
}
