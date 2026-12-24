// ENC-NGW-012 (NEW-02, AT-W-33/34): the Range readout and bar at the room's key, and the band's words for it.
import { expect, test } from 'bun:test';
import { rangeMeter } from '$lib/client/now/range';
import { t } from '$lib/copy';

const range = { lowMidi: 53, highMidi: 74, p05Midi: 56, p95Midi: 72 };

test('the readout is the 5th to 95th percentile notes on the C2–C6 axis', () => {
	const m = rangeMeter(range, 0)!;
	expect(t.wide.range(m.low, m.high)).toBe('G#3–C5');
	expect(m.left).toBeCloseTo(20 / 48);
	expect(m.width).toBeCloseTo(16 / 48);
	expect(t.wide.rangeOpen(m.low, m.high)).toBe('Range G#3 to C5. Open Now');
});

test('Key +2 shifts the readout and the block by two semitones; the block keeps its width', () => {
	const at0 = rangeMeter(range, 0)!;
	const at2 = rangeMeter(range, 2)!;
	expect(t.wide.range(at2.low, at2.high)).toBe('A#3–D5');
	expect(at2.left - at0.left).toBeCloseTo(2 / 48);
	expect(at2.width).toBeCloseTo(at0.width);
});

test('a shift past the axis clamps the block onto the bar', () => {
	const m = rangeMeter({ lowMidi: 70, highMidi: 84, p05Midi: 72, p95Midi: 82 }, 6)!;
	expect(m.left + m.width).toBeCloseTo(1);
	expect(m.high).toBe('E6');
});

test('no range data is no meter', () => {
	expect(rangeMeter(undefined, 2)).toBeNull();
});
