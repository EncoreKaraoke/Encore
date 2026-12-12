// #2546: the new TV's player re-anchors the pitch worklet on every ratio it posts, so a burst of ± presses must reach
// it as few changes, while a song's first key and key 0 are never late.
import '../party/svelte-module';
import { expect, test } from 'bun:test';
import { SHIFT_SETTLE_MS } from '$lib/tv/pitch-shift';

// After the runes are installed: stageAudio reads the page's server clock, a `.svelte.ts` module.
const { keySender, liveShiftOf } = await import('$lib/tv/stage/stageAudio');

function world() {
	const sent: number[] = [];
	const timers: { fn: () => void; ms: number; live: boolean }[] = [];
	const k = keySender((r) => sent.push(r), {
		set: (fn, ms) => timers.push({ fn, ms, live: true }) - 1,
		clear: (id) => {
			if (typeof id === 'number') timers[id].live = false;
		}
	});
	const fire = () => {
		for (const t of timers.splice(0)) if (t.live) t.fn();
	};
	return { k, sent, timers, fire };
}

test('the first key goes at once; a burst after it goes as one change, the last, once it settles', () => {
	const { k, sent, timers, fire } = world();
	k.key(0.9);
	expect(sent).toEqual([0.9]);
	k.key(0.95);
	k.key(1.05);
	k.key(1.12);
	expect(sent).toEqual([0.9]);
	expect(timers.filter((t) => t.live).map((t) => t.ms)).toEqual([SHIFT_SETTLE_MS]);
	fire();
	expect(sent).toEqual([0.9, 1.12]);
	fire();
	expect(sent).toEqual([0.9, 1.12]);
});

test('key 0 goes at once, inside a settle too; the same key twice sends nothing', () => {
	const { k, sent, fire } = world();
	k.key(1);
	expect(sent).toEqual([]);
	k.key(0.9);
	k.key(1.2);
	k.key(1);
	expect(sent).toEqual([0.9, 1]);
	fire();
	expect(sent).toEqual([0.9, 1]);
	// Back to the key already sent inside a settle: nothing is owed.
	k.key(0.8);
	k.key(0.9);
	k.key(0.8);
	fire();
	expect(sent).toEqual([0.9, 1, 0.8]);
});

test('stop() drops a key still settling', () => {
	const { k, sent, fire } = world();
	k.key(0.9);
	k.key(1.1);
	k.stop();
	fire();
	expect(sent).toEqual([0.9]);
});

test('#4514: on files made in a key, the shifter adds only what the room changed since, within its range', () => {
	const at = (keyShift: number, bakedKey?: number) => liveShiftOf({ keyShift, audio: { stemsUrl: '', bakedKey } });
	expect(at(2, 2)).toBe(0);
	expect(at(3, 2)).toBe(1);
	expect(at(0, 2)).toBe(-2);
	expect(at(2)).toBe(2);
	expect(at(7, -7)).toBe(7);
});
