// T-08 (TV-35): the test tone plays through the context it is given, as one buffer source with the rendered tone,
// renders once per page, and reads a context that never resumes as locked.
import { expect, test } from 'bun:test';
import { playTestTone, RESUME_MS, TONE_SEC, type ToneDeps } from '$lib/tv/tone';

function world(resumes: boolean, rate = 48_000) {
	const played: unknown[] = [];
	const renders: number[] = [];
	const buf = { duration: TONE_SEC } as AudioBuffer;
	const ctx = {
		state: 'suspended' as AudioContextState,
		sampleRate: rate,
		destination: {} as AudioDestinationNode,
		resume: () => {
			if (!resumes) return new Promise<void>(() => {});
			ctx.state = 'running';
			return Promise.resolve();
		},
		createBufferSource: () => {
			const src = { buffer: null as AudioBuffer | null, connect: () => {}, start: () => void played.push(src.buffer) };
			return src as unknown as AudioBufferSourceNode;
		}
	};
	const waited: number[] = [];
	const deps: ToneDeps = {
		wait: async (ms) => void waited.push(ms),
		render: async (r) => (renders.push(r), buf)
	};
	return { ctx, deps, played, renders, buf, waited };
}

test('T-08: one buffer source plays the rendered tone on the given context; a second test reuses the rendering', async () => {
	const w = world(true, 44_100);
	expect(await playTestTone(w.ctx, w.deps)).toBe(TONE_SEC);
	expect(await playTestTone(w.ctx, w.deps)).toBe(TONE_SEC);
	expect(w.played).toEqual([w.buf, w.buf]);
	expect(w.renders).toEqual([44_100]);
});

test('T-08: a context that never resumes is locked, and nothing plays (T-07 instead)', async () => {
	const w = world(false);
	expect(await playTestTone(w.ctx, w.deps)).toBeNull();
	expect(w.waited).toEqual([RESUME_MS]);
	expect(w.played).toHaveLength(0);
});
