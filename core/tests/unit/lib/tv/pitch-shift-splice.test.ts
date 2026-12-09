// #2546's splice faults, present on any device: the read pointer drifted and hard re-anchored by up to a grain at a
// steady key, going back to a key replayed the last shift's grain tails, and lyrics ignored the shifter's own delay.
import { test, expect } from 'bun:test';
import { PITCH_WORKLET_SOURCE, semitonesToRatio, shifterDelaySec } from '$lib/tv/pitch-shift';

const RATE = 48000;
const BLOCK = 128;

interface Proc {
	anchored: boolean;
	port: { onmessage: ((e: { data: unknown }) => void) | null };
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

/** A processor at `semis` that counts every time it (re-)anchors its read pointer. */
function counting(semis: number): { p: Proc; anchors: () => number } {
	const p = new (load())();
	let anchored = false;
	let anchors = 0;
	Object.defineProperty(p, 'anchored', {
		get: () => anchored,
		set: (v: boolean) => {
			if (v) anchors++;
			anchored = v;
		}
	});
	p.port.onmessage?.({ data: { ratio: semitonesToRatio(semis) } });
	return { p, anchors: () => anchors };
}

function prng(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s * 1103515245 + 12345) >>> 0;
		return (s / 2 ** 32) * 2 - 1;
	};
}

/** A stereo mix: a chord and a beat in the centre, a different chord panned into each side, a little noise. */
function music(seconds: number, seed: number): Float32Array[] {
	const n = Math.floor(RATE * seconds);
	const rnd = prng(seed);
	const tone = (f: number, t: number, ph: number) =>
		0.3 * Math.sin(2 * Math.PI * f * t + ph) + 0.15 * Math.sin(2 * Math.PI * f * 1.498 * t + ph);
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
	const blocks = Math.floor(input[0].length / BLOCK);
	const out = input.map(() => new Float32Array(blocks * BLOCK));
	for (let b = 0; b < blocks; b++) {
		const outs = input.map(() => new Float32Array(BLOCK));
		p.process([input.map((s) => s.subarray(b * BLOCK, (b + 1) * BLOCK))], [outs]);
		outs.forEach((o, c) => out[c].set(o, b * BLOCK));
	}
	return out;
}

test('#2546: at a steady key the read pointer anchors once and never jumps again', () => {
	// The jump was a hard splice of up to a grain (~21 ms), heard as a doubled or skipped beat, 1.7-17 times a second.
	for (const semis of [-7, -5, -2, 2, 5, 7]) {
		const { p, anchors } = counting(semis);
		drive(p, music(6, 7 + semis));
		expect({ semis, anchors: anchors() }).toEqual({ semis, anchors: 1 });
	}
});

test('#2546: going back to a key after key 0 plays no tail of the last shift', () => {
	const p = new (load())();
	p.port.onmessage?.({ data: { ratio: semitonesToRatio(3) } });
	drive(p, music(1, 3));
	p.port.onmessage?.({ data: { ratio: 1 } });
	// Long enough at key 0 that the input history is silent too: anything heard next is what the accumulators kept.
	drive(p, [new Float32Array(RATE / 2), new Float32Array(RATE / 2)]);
	p.port.onmessage?.({ data: { ratio: semitonesToRatio(-3) } });
	const [l, r] = drive(p, [new Float32Array(RATE / 4), new Float32Array(RATE / 4)]);
	expect(Math.max(...l.map(Math.abs), ...r.map(Math.abs))).toBe(0);
});

/** Where a signal's energy sits, in samples: the centroid of its squared envelope. */
function centroid(s: Float32Array): number {
	let w = 0;
	let at = 0;
	for (let i = 0; i < s.length; i++) {
		w += s[i] * s[i];
		at += i * s[i] * s[i];
	}
	return at / w;
}

test('#2546: shifterDelaySec is the delay the shifter adds, so lyrics follow the shifted audio', () => {
	// A 1 kHz burst every 0.25 s; each burst's energy centroid out, against in, is the delay heard.
	const n = RATE * 3;
	const input = new Float32Array(n);
	const period = RATE / 4;
	const burst = 480;
	for (let i = 0; i < n; i++) {
		const k = i % period;
		if (k < burst) input[i] = Math.sin((Math.PI * k) / burst) ** 2 * Math.sin((2 * Math.PI * 1000 * i) / RATE);
	}
	for (const semis of [-7, -5, -3, -2, -1, 1, 2, 3, 5, 7]) {
		const p = new (load())();
		const ratio = semitonesToRatio(semis);
		p.port.onmessage?.({ data: { ratio } });
		const [out] = drive(p, [input]);
		const delays: number[] = [];
		for (let start = period * 2; start + period <= out.length; start += period) {
			delays.push(
				(centroid(out.subarray(start, start + period)) - centroid(input.subarray(start, start + period))) / RATE
			);
		}
		const mean = delays.reduce((a, b) => a + b, 0) / delays.length;
		// Main left this ~31-37 ms out of the lyrics' clock.
		expect(Math.abs(mean - shifterDelaySec(ratio, RATE))).toBeLessThan(0.0015);
	}
	expect(shifterDelaySec(1, RATE)).toBe(0);
});
