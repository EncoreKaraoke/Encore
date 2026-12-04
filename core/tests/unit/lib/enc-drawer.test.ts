// C1b's gesture rules (02 C1b C-DRW-02, C9 C-SHT-05): where a snapping drawer settles, and when a pull-up opens it.
import { test, expect } from 'bun:test';
import { settle, pullOpens, isStale, FLING_PX_PER_MS } from '$lib/components/enc/sheet/useSheetDrag.svelte';
import { SNAPS, snapFor } from '$lib/client/drawer/snaps';

const VH = 1000; // snaps at 500 and 880 px

test('#2308 review: a finger that stops for over 100 ms before lifting does not fling', () => {
	expect(isStale(1000, 1100)).toBe(false);
	expect(isStale(1000, 1101)).toBe(true);
});

test('C-DRW-01: the song card opens at 50 %, The line at 88 %', () => {
	expect(SNAPS).toEqual([0.5, 0.88]);
	expect([snapFor('song'), snapFor('line')]).toEqual([0, 1]);
});

test('C-DRW-02: a slow drag settles on the nearest snap', () => {
	expect(settle(SNAPS, 0, -300, VH, 0)).toBe(1); // 500 -> 800: nearer 880
	expect(settle(SNAPS, 0, -100, VH, 0)).toBe(0); // 500 -> 600
	expect(settle(SNAPS, 1, 250, VH, 0)).toBe(0); // 880 -> 630
	expect(settle(SNAPS, 1, 100, VH, 0)).toBe(1); // 880 -> 780
});

test('C-DRW-02, C-SHT-05: one close rule, past half the lowest snap or a downward fling', () => {
	expect(settle(SNAPS, 0, 251, VH, 0)).toBe('close'); // 249 px left < 250
	expect(settle(SNAPS, 0, 249, VH, 0)).toBe(0);
	expect(settle(SNAPS, 1, 631, VH, 0)).toBe('close');
	expect(settle(SNAPS, 0, 10, VH, FLING_PX_PER_MS + 0.1)).toBe('close');
});

test('a fling moves one snap: up from 50 % opens to 88 %, down from 88 % drops to 50 %', () => {
	expect(settle(SNAPS, 0, -10, VH, -(FLING_PX_PER_MS + 0.1))).toBe(1);
	expect(settle(SNAPS, 1, -10, VH, -(FLING_PX_PER_MS + 0.1))).toBe(1);
	expect(settle(SNAPS, 1, 10, VH, FLING_PX_PER_MS + 0.1)).toBe(0);
});

test('C-SHT-05: a pull-up opens past 45 % revealed or on an upward fling, else slides back', () => {
	expect(pullOpens(226, 500, 0)).toBe(true);
	expect(pullOpens(224, 500, 0)).toBe(false);
	expect(pullOpens(20, 500, -(FLING_PX_PER_MS + 0.1))).toBe(true);
	expect(pullOpens(20, 500, -FLING_PX_PER_MS)).toBe(false);
});
