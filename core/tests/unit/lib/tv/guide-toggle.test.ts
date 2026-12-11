// #5483: a guide toggle mid-song moves only the guide gain. The TV used to load the stems file at level 0 and the
// guide mix above it, so Off -> Low (and back) swapped the element's file, reloaded it and seeked: a hiccup.
import '../party/svelte-module';
import { afterAll, beforeAll, expect, test } from 'bun:test';

const { createStageAudio, srcOf } = await import('$lib/tv/stage/stageAudio');

const g = globalThis as Record<string, unknown>;
const saved = { HTMLMediaElement: g.HTMLMediaElement };
beforeAll(() => {
	g.HTMLMediaElement = {
		HAVE_NOTHING: 0,
		HAVE_METADATA: 1,
		HAVE_CURRENT_DATA: 2,
		HAVE_FUTURE_DATA: 3,
		HAVE_ENOUGH_DATA: 4
	};
});
afterAll(() => Object.assign(g, saved));

class FakeAudio extends EventTarget {
	readyState = 4;
	networkState = 1;
	paused = true;
	seeking = false;
	currentTime = 0;
	srcSets: string[] = [];
	#src = '';
	get src() {
		return this.#src;
	}
	set src(v: string) {
		this.#src = v;
		this.srcSets.push(v);
	}
	load() {}
	play() {
		this.paused = false;
		return Promise.resolve();
	}
	pause() {
		this.paused = true;
	}
}

const node = () => ({ connect: (n: unknown) => n ?? node(), gain: { value: 0 }, fftSize: 0 });
const gains: { value: number }[] = [];
const ctx = {
	state: 'running',
	currentTime: 0,
	destination: node(),
	createChannelSplitter: node,
	createChannelMerger: node,
	createGain: () => {
		const n = node();
		gains.push(n.gain);
		return n;
	},
	createAnalyser: node,
	createMediaElementSource: node
};
const clock = { context: () => ctx, songSec: () => 0, play() {}, pause() {}, stop() {}, hold() {} };

test('srcOf: a song with a guide mix plays the mix; one without plays its stems', () => {
	expect(srcOf({ audio: { stemsUrl: '/stems/a.flac', guideUrl: '/mix/a.flac' } })).toBe('/mix/a.flac');
	expect(srcOf({ audio: { stemsUrl: '/stems/a.flac' } })).toBe('/stems/a.flac');
});

test('#5483: Off -> Low -> Off mid-song keeps the file and the playhead, and moves only the guide gain', async () => {
	const el = new FakeAudio();
	const audio = createStageAudio(el as unknown as HTMLAudioElement, clock as never, {
		send: () => {},
		onSlow: () => {},
		onRun: () => {},
		onSeek: () => {},
		linkUp: () => true
	});
	const positionAt = new Date().toISOString();
	const now = (guideLevel: number) =>
		({
			turnId: 't-1',
			state: 'playing',
			headRev: 1,
			keyShift: 0,
			guideLevel,
			positionSec: 30,
			positionAt,
			durationSec: 180,
			audio: { stemsUrl: '/stems/a.flac', guideUrl: '/mix/a.flac' }
		}) as never;
	await audio.update(now(0));
	el.currentTime = 30;
	// The guide gain is the graph's first `createGain` (stageAudio's `build`).
	const guide = gains[0]!;
	const loaded = el.srcSets.length;
	let seeks = 0;
	Object.defineProperty(el, 'currentTime', { get: () => 30, set: () => void seeks++ });
	for (const level of [0.5, 0, 1, 0]) {
		await audio.update(now(level));
		expect(guide.value).toBe(level);
	}
	expect(el.srcSets.slice(loaded), 'no new file on a toggle').toEqual([]);
	expect(seeks, 'no seek on a toggle').toBe(0);
	expect(el.src).toBe('/mix/a.flac');
	expect(el.paused).toBe(false);
});
