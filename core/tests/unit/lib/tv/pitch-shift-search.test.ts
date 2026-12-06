// The alignment search reads the channels' SUM, every 4th sample of its window, at a coarse stride of 16: a fraction of
// an exhaustive per-channel search's cost (#2546). These pin that it still lands where that search would, and that
// summing a guide mix into one stereo bus before the shifter changes nothing audible.
import { test, expect } from 'bun:test';
import { PITCH_WORKLET_SOURCE, semitonesToRatio } from '$lib/tv/pitch-shift';

const RATE = 48000;
const BLOCK = 128;
const HIST = 4096;
const SEARCH = 256;

interface Chan {
	hist: Float32Array;
	outAcc: Float32Array;
	outNorm: Float32Array;
}
interface Proc {
	ratio: number;
	readPos: number;
	writePos: number;
	outHead: number;
	chan: Chan[];
	port: { onmessage: ((e: { data: unknown }) => void) | null };
	align(stride: number, around?: number): number;
	process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

let procClass: (new () => Proc) | undefined;
function load(): new () => Proc {
	if (procClass) return procClass;
	let registered: unknown;
	class StubProcessor {
		port = { onmessage: null as ((e: { data: unknown }) => void) | null };
	}
	new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', PITCH_WORKLET_SOURCE)(
		StubProcessor,
		(_n: string, c: unknown) => (registered = c),
		RATE
	);
	procClass = registered as new () => Proc;
	return procClass;
}

function prng(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s * 1103515245 + 12345) >>> 0;
		return (s / 2 ** 32) * 2 - 1;
	};
}

/** A stereo mix: a chord and a beat in the centre, with a different chord panned into each side, plus a little noise. */
function signal(seconds: number, seed: number): Float32Array[] {
	const n = Math.floor(RATE * seconds);
	const rnd = prng(seed);
	const tone = (f: number, t: number, ph: number) =>
		0.3 * Math.sin(2 * Math.PI * f * t + ph) +
		0.15 * Math.sin(2 * Math.PI * f * 1.498 * t + ph) +
		0.1 * Math.sin(2 * Math.PI * f * 2.52 * t);
	const l = new Float32Array(n);
	const r = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		const t = i / RATE;
		const beat = i % 12000 < 1500 ? Math.exp(-(i % 12000) / 400) * rnd() : 0;
		const mid = tone(220, t, 0) + 0.35 * beat;
		l[i] = mid + 0.3 * (tone(329.6, t, 0) + 0.05 * rnd());
		r[i] = mid + 0.3 * (tone(392, t, 1) + 0.05 * rnd());
	}
	return [l, r];
}

function drive(p: Proc, input: Float32Array[]): Float32Array[] {
	const ch = input.length;
	const blocks = Math.floor(input[0].length / BLOCK);
	const out = Array.from({ length: ch }, () => new Float32Array(blocks * BLOCK));
	for (let b = 0; b < blocks; b++) {
		const ins = input.map((s) => s.subarray(b * BLOCK, (b + 1) * BLOCK));
		const outs = Array.from({ length: ch }, () => new Float32Array(BLOCK));
		p.process([ins], [outs]);
		for (let c = 0; c < ch; c++) out[c].set(outs[c], b * BLOCK);
	}
	return out;
}

/** The exhaustive reference: every offset, a 200-sample window every other sample, correlated per channel. Each
 *  channel's history around the read head is copied out once per grain (out of range reads 0, as the ring does), so
 *  the 513 × 100 × channels reads are plain array reads; the sums are the same, in the same order. */
function referenceScores(p: Proc): Map<number, number> {
	const scores = new Map<number, number>();
	const accLen = p.chan[0].outAcc.length;
	const lo = Math.floor(p.readPos) - SEARCH;
	const len = SEARCH * 2 + Math.ceil(200 * p.ratio) + 3;
	const wins = p.chan.map((s) =>
		Float32Array.from({ length: len }, (_, j) => {
			const i = lo + j;
			return i < 0 || i >= p.writePos || i < p.writePos - HIST ? 0 : s.hist[i % HIST];
		})
	);
	for (let off = -SEARCH; off <= SEARCH; off++) {
		let dot = 0;
		let energy = 0;
		for (let k = 0; k < 200; k += 2) {
			const oi = (p.outHead + k) % accLen;
			for (let c = 0; c < p.chan.length; c++) {
				const s = p.chan[c];
				const n = s.outNorm[oi];
				if (n <= 1e-6) continue;
				const rp = p.readPos + off + k * p.ratio;
				const idx = Math.floor(rp);
				const frac = rp - idx;
				const w = wins[c];
				const cand = w[idx - lo] * (1 - frac) + w[idx - lo + 1] * frac;
				dot += (s.outAcc[oi] / n) * cand;
				energy += cand * cand;
			}
		}
		scores.set(off, energy > 1e-9 ? dot / Math.sqrt(energy) : 0);
	}
	return scores;
}

/** Each grain's chosen offset, beside the score the reference gives it and the reference's own best. */
function decisions(semitones: number, input: Float32Array[]) {
	const Proc = load();
	const p = new Proc();
	p.port.onmessage?.({ data: { ratio: semitonesToRatio(semitones) } });
	const align = Proc.prototype.align;
	const rows: { chosen: number; best: number; chosenScore: number; bestScore: number }[] = [];
	let ref: Map<number, number> | null = null;
	p.align = function (this: Proc, stride: number, around?: number) {
		if (around === undefined) ref = referenceScores(this);
		const r = align.call(this, stride, around);
		if (around !== undefined && ref) {
			let best = 0;
			let bestScore = -Infinity;
			for (const [off, s] of ref) if (s > bestScore) [best, bestScore] = [off, s];
			rows.push({ chosen: r, best, chosenScore: ref.get(r)!, bestScore });
		}
		return r;
	};
	drive(p, input);
	return rows;
}

test('the cheap search picks the offset an exhaustive per-channel search would, at every key', () => {
	// Scored on the exhaustive search's own measure: the chosen offset must reach nearly the best score it finds, on
	// average, and land within 2 samples of its winner on most grains.
	const input = signal(1, 7);
	for (const semis of [-7, -2, 2, 7]) {
		const rows = decisions(semis, input).slice(8); // before the 8th grain the accumulator is still filling
		expect(rows.length).toBeGreaterThan(100);
		const near = rows.filter((r) => Math.abs(r.chosen - r.best) <= 2).length / rows.length;
		const mean = rows.reduce((a, r) => a + (r.bestScore > 0 ? r.chosenScore / r.bestScore : 1), 0) / rows.length;
		expect(near, `key ${semis}: share of grains within 2 samples`).toBeGreaterThan(0.9);
		expect(mean, `key ${semis}: mean score against the best`).toBeGreaterThan(0.99);
	}
});

test('a guide mix summed into one stereo bus BEFORE the shifter sounds the same as shifting its four channels', () => {
	// The graph used to shift the instrumental and vocals pairs as four channels and apply the guide gain after. Gains
	// are linear and the search reads the channels' sum, so at guide level 1 the two orders differ only by float rounding.
	const inst = signal(1, 3);
	const voc = signal(1, 11).map((ch) => ch.map((v) => 0.5 * v));
	const Proc = load();
	for (const semis of [-3, 5]) {
		const ratio = semitonesToRatio(semis);
		const four = new Proc();
		four.port.onmessage?.({ data: { ratio } });
		const quad = drive(four, [...inst, ...voc]);
		const two = new Proc();
		two.port.onmessage?.({ data: { ratio } });
		const bus = drive(two, [inst[0].map((v, i) => v + voc[0][i]), inst[1].map((v, i) => v + voc[1][i])]);
		let maxErr = 0;
		let peak = 0;
		for (let c = 0; c < 2; c++) {
			for (let i = 0; i < bus[c].length; i++) {
				maxErr = Math.max(maxErr, Math.abs(bus[c][i] - (quad[c][i] + quad[c + 2][i])));
				peak = Math.max(peak, Math.abs(bus[c][i]));
			}
		}
		expect(peak).toBeGreaterThan(0.1);
		expect(maxErr, `key ${semis}`).toBeLessThan(1e-4);
	}
});
