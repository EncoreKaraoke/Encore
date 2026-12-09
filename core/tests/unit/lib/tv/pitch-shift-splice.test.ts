// #2546's splice faults, present on any device: the read pointer drifted and hard re-anchored by up to a grain at a
// steady key, going back to a key replayed the last shift's grain tails, and lyrics ignored the shifter's own delay.
import { test, expect } from 'bun:test';
import { ALIGN_SEARCH, PITCH_WORKLET_SOURCE, semitonesToRatio, shifterDelaySec } from '$lib/tv/pitch-shift';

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

/** A 1 kHz burst of 10 ms at the start of every `period`: each one's energy centroid out, against in, is the delay. */
function bursts(n: number, period: number): Float32Array {
	const input = new Float32Array(n);
	const burst = 480;
	for (let i = 0; i < n; i++) {
		const k = i % period;
		if (k < burst) input[i] = Math.sin((Math.PI * k) / burst) ** 2 * Math.sin((2 * Math.PI * 1000 * i) / RATE);
	}
	return input;
}

/** Each period's delay out against in, in seconds, and its energy out over in. */
function heard(input: Float32Array, out: Float32Array, period: number, from = 0) {
	const rows: { at: number; delay: number; energy: number }[] = [];
	const energy = (s: Float32Array) => s.reduce((a, v) => a + v * v, 0);
	for (let start = from; start + period <= out.length; start += period) {
		const i = input.subarray(start, start + period);
		const o = out.subarray(start, start + period);
		rows.push({ at: start / RATE, delay: (centroid(o) - centroid(i)) / RATE, energy: energy(o) / energy(i) });
	}
	return rows;
}

test('#2546: shifterDelaySec is the delay the shifter adds, so lyrics follow the shifted audio', () => {
	const period = RATE / 4;
	const input = bursts(RATE * 3, period);
	for (const semis of [-7, -5, -3, -2, -1, 0, 1, 2, 3, 5, 7]) {
		const p = new (load())();
		p.port.onmessage?.({ data: { ratio: semitonesToRatio(semis) } });
		const [out] = drive(p, [input]);
		const delays = heard(input, out, period, period * 2).map((r) => r.delay);
		const mean = delays.reduce((a, b) => a + b, 0) / delays.length;
		// Main left this ~31-37 ms out of the lyrics' clock.
		expect({ semis, off: Math.abs(mean - shifterDelaySec(RATE)) < 0.001 }).toEqual({ semis, off: true });
	}
});

// #4274: key 0 played its input at once and every key ~35 ms late, so a change into a key replayed ~35 ms and one back
// to key 0 skipped it. Each change lands 20 ms after a burst starts, inside that window: main heard the burst twice
// going in (a centroid ~17 ms) and lost it going out (no energy).
test('#4274: a key change neither repeats nor skips the song: the delay holds across 0, key and key changes', () => {
	const period = RATE / 10;
	const keys = [0, 2, -3, 0, 7, 0, -5, 5, 0];
	const span = 6 * period; // 0.6 s at each key
	const lead = Math.floor((RATE * 0.02) / BLOCK) * BLOCK;
	const n = keys.length * span + lead;
	const input = bursts(n, period);
	const p = new (load())();
	const out = new Float32Array(n);
	let at = 0;
	keys.forEach((semis, k) => {
		const end = k === keys.length - 1 ? n : (k + 1) * span + lead;
		p.port.onmessage?.({ data: { ratio: semitonesToRatio(semis) } });
		const [o] = drive(p, [input.subarray(at, end)]);
		out.set(o, at);
		at = end;
	});
	const D = shifterDelaySec(RATE);
	const rows = heard(input, out, period);
	// Every burst once, and no further off than the grains' alignment may move one at a steady key (ALIGN_SEARCH, 5.3
	// ms): the first burst into a key comes ~5 ms early, as the alignment has no grains before it to follow.
	const slack = ALIGN_SEARCH / RATE + 0.001;
	for (const r of rows) {
		expect({ at: r.at, near: Math.abs(r.delay - D) < slack, there: r.energy > 0.05 }).toEqual({
			at: r.at,
			near: true,
			there: true
		});
	}
	// The first burst into a key from 0 keeps its level, as the grains align from the second one: 0.32, 0.26 and 0.82
	// of its input into +2, +7 and -5. Aligned from past a grain, as main did, it fades to 0.07, 0.20 and 0.12: the
	// floor sits between +7's two, so each change alone catches a revert.
	keys.forEach((semis, k) => {
		if (k === 0 || keys[k - 1] !== 0 || semis === 0) return;
		const first = rows.find((r) => Math.round(r.at * RATE) === k * span)!;
		expect({ into: semis, kept: first.energy > 0.24 }).toEqual({ into: semis, kept: true });
	});
	// And each key's bursts on average where key 0's are, within 1 ms.
	keys.forEach((semis, k) => {
		const mine = rows.filter((r) => r.at * RATE >= k * span + lead && r.at * RATE < (k + 1) * span + lead);
		const mean = mine.reduce((a, r) => a + r.delay, 0) / mine.length;
		expect({ semis, k, off: Math.abs(mean - D) < 0.001 }).toEqual({ semis, k, off: true });
	});
});

test('#4274: a change into or out of key 0 crosses over, with no step bigger than the song makes itself', () => {
	// Main cut between the input and the shifted output in one sample: a step up to 20x the steady largest.
	const n = RATE * 4;
	const [l, r] = music(4, 11);
	const keys = [0, 3, 0, -4, 0];
	const span = Math.floor(n / keys.length / BLOCK) * BLOCK;
	const p = new (load())();
	const out = [new Float32Array(n), new Float32Array(n)];
	keys.forEach((semis, k) => {
		p.port.onmessage?.({ data: { ratio: semitonesToRatio(semis) } });
		const end = k === keys.length - 1 ? n : (k + 1) * span;
		drive(p, [l.subarray(k * span, end), r.subarray(k * span, end)]).forEach((o, c) => out[c].set(o, k * span));
	});
	const step = (s: Float32Array, a: number, b: number) => {
		let m = 0;
		for (let i = a + 1; i < b; i++) m = Math.max(m, Math.abs(s[i] - s[i - 1]));
		return m;
	};
	for (const s of out) {
		for (let k = 1; k < keys.length; k++) {
			const c = k * span;
			const steady = Math.max(step(s, c - span / 2, c - 2400), step(s, c + span / 2, c + span - 2400));
			expect({ k, near: step(s, c - 960, c + 4800) <= 1.5 * steady }).toEqual({ k, near: true });
		}
	}
});
