// #3067 (TVS-15): `watchFit` refits when the faces finish loading, without reading `document.fonts.ready` on a mount
// once they have (Chrome brings style up to date for that getter, so a new screen's style ran inside its mount task).
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { watchFit } from '$lib/tv/fit';

const g = globalThis as Record<string, unknown>;
const saved = { doc: g.document, raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame };

let frames: ((t: number) => void)[] = [];
let reads = 0;
let finish: () => void = () => {};
let fonts: EventTarget & { status: FontFaceSetLoadStatus };

/** A `document.fonts` in `status`, counting reads of `ready`, which resolves on `finish()`. */
function faces(status: FontFaceSetLoadStatus): void {
	reads = 0;
	const ready = new Promise<void>((r) => (finish = r));
	fonts = Object.assign(new EventTarget(), { status });
	Object.defineProperty(fonts, 'ready', { get: () => (reads++, ready) });
	g.document = { fonts };
}

beforeEach(() => {
	frames = [];
	g.requestAnimationFrame = (cb: (t: number) => void) => frames.push(cb);
	g.cancelAnimationFrame = () => {};
});
afterAll(() =>
	Object.assign(g, { document: saved.doc, requestAnimationFrame: saved.raf, cancelAnimationFrame: saved.caf })
);

const stops: (() => void)[] = [];
afterEach(() => stops.splice(0).forEach((s) => s()));

/** Mount a fit on a row with no parent; returns how many passes have run, after the next frame and its timeout. */
function mount(): () => Promise<number> {
	let passes = 0;
	const w = watchFit({ parentElement: null } as HTMLElement, () => passes++);
	stops.push(w.stop);
	return async () => {
		frames.splice(0).forEach((f) => f(performance.now()));
		await Bun.sleep(2);
		return passes;
	};
}

test('faces already loaded: no read of fonts.ready on a mount; a later load still refits', async () => {
	faces('loaded');
	const passes = mount();
	expect(await passes()).toBe(1);
	expect(reads).toBe(0);
	fonts.dispatchEvent(new Event('loadingdone'));
	expect(await passes()).toBe(2);
});

test('mounted while the faces load: it refits once they finish', async () => {
	faces('loading');
	const passes = mount();
	expect(await passes()).toBe(1);
	finish();
	await Promise.resolve();
	expect(await passes()).toBe(2);
});

test('after stop, a load no longer refits', async () => {
	faces('loaded');
	const passes = mount();
	expect(await passes()).toBe(1);
	stops.splice(0).forEach((s) => s());
	fonts.dispatchEvent(new Event('loadingdone'));
	expect(await passes()).toBe(1);
});
