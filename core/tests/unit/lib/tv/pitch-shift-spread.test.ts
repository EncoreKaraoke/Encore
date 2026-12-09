// #2546 fix 4: one grain is laid per 256 output samples, so all of a grain's work landed in every second 128-frame
// quantum and the one between only copied. Its first quantum's worth is laid when it starts and the rest at the start
// of the next quantum, so no quantum lays a whole grain, and not one sample changes.
import { test, expect } from 'bun:test';
import { PITCH_WORKLET_SOURCE, semitonesToRatio } from '$lib/tv/pitch-shift';

const RATE = 48000;
const GRAIN = 1024;

interface Proc {
	port: { onmessage: ((e: { data: unknown }) => void) | null };
	lay(base: number, ola: number, head: number, channels: number, k0: number, k1: number): void;
	layTail(): void;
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

/** A chord and a beat on every channel, a different chord on each, a little noise. */
function music(seconds: number, channels: number, seed: number): Float32Array[] {
	const n = Math.floor(RATE * seconds);
	const rnd = prng(seed);
	const tone = (f: number, t: number, ph: number) =>
		0.3 * Math.sin(2 * Math.PI * f * t + ph) + 0.15 * Math.sin(2 * Math.PI * f * 1.498 * t + ph);
	const out = Array.from({ length: channels }, () => new Float32Array(n));
	for (let i = 0; i < n; i++) {
		const t = i / RATE;
		const beat = i % 12000 < 1500 ? Math.exp(-(i % 12000) / 400) * rnd() : 0;
		const mid = tone(220, t, 0) + 0.35 * beat;
		for (let c = 0; c < channels; c++) out[c][i] = mid + 0.3 * (tone(329.6 + 31 * c, t, c) + 0.05 * rnd());
	}
	return out;
}

/** Into a key, between keys, to 0 and back: [sample, semitones]. */
const KEYS: [number, number][] = [
	[0, -2],
	[14 * 2048, 3],
	[30 * 2048, 0],
	[40 * 2048, -5],
	[56 * 2048, 7]
];

/** Drives a fresh processor in blocks of `block` through `KEYS`; `onBlock` hears each block's end. */
function run(input: Float32Array[], block: number, onBlock?: () => void): Float32Array[] {
	const p = new (load())();
	const n = input[0].length;
	const out = input.map(() => new Float32Array(n));
	let next = 0;
	for (let at = 0; at + block <= n; at += block) {
		while (next < KEYS.length && KEYS[next][0] <= at)
			p.port.onmessage?.({ data: { ratio: semitonesToRatio(KEYS[next++][1]) } });
		const outs = input.map(() => new Float32Array(block));
		p.process([input.map((s) => s.subarray(at, at + block))], [outs]);
		outs.forEach((o, c) => out[c].set(o, at));
		onBlock?.();
	}
	return out;
}

test('#2546: no render quantum lays a whole grain; each lays at most its share of one', () => {
	const Proc = load();
	const lay = Proc.prototype.lay;
	const perQuantum: number[] = [];
	let laid = 0;
	Proc.prototype.lay = function (this: Proc, ...a: Parameters<Proc['lay']>) {
		laid += a[5] - a[4];
		return lay.apply(this, a);
	};
	try {
		run(music(3, 2, 3), 128, () => {
			perQuantum.push(laid);
			laid = 0;
		});
	} finally {
		Proc.prototype.lay = lay;
	}
	// While shifted (all but key 0's 10 of 70 blocks of 2048), both quanta of every hop lay part of a grain, and neither
	// lays all of one.
	const busy = perQuantum.filter((n) => n > 0);
	expect(busy.length, 'quanta that lay grain samples').toBeGreaterThan(perQuantum.length * 0.8);
	expect(Math.max(...perQuantum), 'grain samples laid in one quantum').toBeLessThan(GRAIN);
});

/** The same run with every grain laid whole when it starts, as before the spread. */
function whole(input: Float32Array[], block: number): Float32Array[] {
	const Proc = load();
	const { lay, layTail } = Proc.prototype;
	Proc.prototype.lay = function (this: Proc, ...[base, ola, head, channels, k0, k1]: Parameters<Proc['lay']>) {
		return lay.call(this, base, ola, head, channels, k0, k0 === 0 ? GRAIN : k1);
	};
	Proc.prototype.layTail = () => {};
	try {
		return run(input, block);
	} finally {
		Object.assign(Proc.prototype, { lay, layTail });
	}
}

test('#2546: spread over two quanta, the output is the same sample for sample, stereo and 4 channels', () => {
	// 128 is every browser's quantum. 64 lays a grain's rest after less of it has played; 2048 holds several grains, so
	// each rest is laid inside the quantum, before its first sample is played. 256 is a quantum a renderSizeHint can ask
	// for (#4429 review).
	for (const channels of [2, 4]) {
		const input = music(3, channels, 5);
		for (const block of [128, 64, 256, 2048]) {
			const out = run(input, block);
			const ref = whole(input, block);
			for (let c = 0; c < channels; c++) expect(out[c], `${channels} channels, block ${block}`).toEqual(ref[c]);
		}
	}
});
