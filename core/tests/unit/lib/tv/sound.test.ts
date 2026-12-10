// T-07 (TV-32, TV-35): a context still suspended a second after its resume is blocked; one that runs is ok, whenever it
// starts to; a press resumes it in the gesture and plays 50 ms of silence through it.
import { expect, test } from 'bun:test';
import { BLOCKED_AFTER_MS, unlock, watchSound, type SoundCtx } from '$lib/tv/sound';

function fakeCtx(state: AudioContextState, resumeTo: AudioContextState = state) {
	const listeners: (() => void)[] = [];
	const played: number[] = [];
	const ctx = {
		state,
		sampleRate: 48_000,
		destination: {},
		resume: async () => {
			ctx.state = resumeTo;
			for (const l of listeners) l();
		},
		createBuffer: (_ch: number, length: number) => ({ length }),
		createBufferSource: () => {
			const s = { buffer: null as { length: number } | null, connect() {}, start: () => played.push(s.buffer!.length) };
			return s;
		},
		addEventListener: (_: string, l: () => void) => listeners.push(l),
		removeEventListener: (_: string, l: () => void) => listeners.splice(listeners.indexOf(l), 1)
	};
	return { ctx: ctx as unknown as SoundCtx & { state: AudioContextState }, played, listeners };
}

function timers() {
	const due: { fn: () => void; ms: number }[] = [];
	return {
		due,
		setTimeout: ((fn: () => void, ms: number) => due.push({ fn, ms })) as unknown as typeof setTimeout,
		clearTimeout: ((t?: number) => {
			if (t) due[t - 1]!.fn = () => {};
		}) as unknown as typeof clearTimeout
	};
}

function fakeDoc() {
	const listeners: (() => void)[] = [];
	const doc = {
		hidden: false,
		addEventListener: (_: string, l: () => void) => listeners.push(l),
		removeEventListener: (_: string, l: () => void) => listeners.splice(listeners.indexOf(l), 1),
		set: (hidden: boolean) => {
			doc.hidden = hidden;
			for (const l of [...listeners]) l();
		}
	};
	return { doc: doc as unknown as Document & { set: (hidden: boolean) => void }, listeners };
}

test('suspended a second after its resume is blocked; it becomes ok the moment it runs', async () => {
	const { ctx, listeners } = fakeCtx('suspended');
	const said: string[] = [];
	const clock = timers();
	watchSound(ctx, (a) => said.push(a), clock, fakeDoc().doc);
	await Promise.resolve();
	expect(clock.due.map((d) => d.ms)).toEqual([BLOCKED_AFTER_MS]);
	clock.due[0]!.fn();
	expect(said).toEqual(['blocked']);
	// A gesture later: the context starts to run and says so.
	ctx.state = 'running';
	for (const l of [...listeners]) l();
	expect(said).toEqual(['blocked', 'ok']);
});

test('a context that resumes at once is ok, and the teardown stops listening', async () => {
	const { ctx, listeners } = fakeCtx('suspended', 'running');
	const said: string[] = [];
	const clock = timers();
	const page = fakeDoc();
	const stop = watchSound(ctx, (a) => said.push(a), clock, page.doc);
	await Promise.resolve();
	clock.due[0]!.fn();
	expect(said.at(-1)).toBe('ok');
	stop();
	expect(listeners).toHaveLength(0);
	expect(page.listeners).toHaveLength(0);
});

test('#2779: shown again, a context still suspended a second later is blocked; none is checked while hidden', async () => {
	const { ctx } = fakeCtx('suspended', 'running');
	const said: string[] = [];
	const clock = timers();
	const page = fakeDoc();
	watchSound(ctx, (a) => said.push(a), clock, page.doc);
	await Promise.resolve();
	clock.due[0]!.fn();
	expect(said).toEqual(['ok']);
	// Hidden: the page suspends the context itself (TV-43), so nothing is checked.
	ctx.state = 'suspended';
	page.doc.set(true);
	expect(clock.due).toHaveLength(1);
	// Shown, and the page's resume is refused: a second later it is blocked.
	page.doc.set(false);
	expect(clock.due.map((d) => d.ms)).toEqual([BLOCKED_AFTER_MS, BLOCKED_AFTER_MS]);
	clock.due[1]!.fn();
	expect(said).toEqual(['ok', 'blocked']);
});

test('T-07 §12: a running context suspended mid-night with the page shown is blocked a second later', async () => {
	const { ctx, listeners } = fakeCtx('suspended', 'running');
	const said: string[] = [];
	const clock = timers();
	watchSound(ctx, (a) => said.push(a), clock, fakeDoc().doc);
	await Promise.resolve();
	clock.due[0]!.fn();
	expect(said).toEqual(['ok']);
	ctx.state = 'suspended';
	for (const l of [...listeners]) l();
	expect(clock.due.map((d) => d.ms)).toEqual([BLOCKED_AFTER_MS, BLOCKED_AFTER_MS]);
	clock.due[1]!.fn();
	expect(said).toEqual(['ok', 'blocked']);
});

test('hidden before the first check, it waits for the page to be shown', async () => {
	const { ctx } = fakeCtx('suspended');
	const said: string[] = [];
	const clock = timers();
	const page = fakeDoc();
	watchSound(ctx, (a) => said.push(a), clock, page.doc);
	page.doc.set(true);
	clock.due[0]!.fn();
	expect(said).toEqual([]);
	page.doc.set(false);
	clock.due[1]!.fn();
	expect(said).toEqual(['blocked']);
});

test('unlock plays 50 ms of silence and says whether it runs; a refused one leaves it blocked', async () => {
	const ok = fakeCtx('suspended', 'running');
	expect(await unlock(ok.ctx)).toBe(true);
	expect(ok.played).toEqual([2_400]);
	const refused = fakeCtx('suspended', 'suspended');
	expect(await unlock(refused.ctx)).toBe(false);
});
