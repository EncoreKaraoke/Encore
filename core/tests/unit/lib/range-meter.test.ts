// ENC-NGW-012, ENC-NGBE-010 (NEW-02, AT-W-33, AT-BE-11): the Range readout and bars at the room's key, and their words.
import { expect, test } from 'bun:test';
import { rangeMeter } from '$lib/client/now/range';
import { t } from '$lib/copy';

const range = { lowMidi: 53, highMidi: 74, p05Midi: 56, p95Midi: 72 };
const s = t.turn.sound;

test('the readout is the 5th to 95th percentile notes on the C2–C6 axis', () => {
	const m = rangeMeter(range, 0)!;
	expect(s.rangeValue(m.low, m.high)).toBe('G#3–C5');
	expect(s.rangeAria(m.low, m.high)).toBe('Range G#3 to C5');
	expect(t.wide.rangeOpen(m.low, m.high)).toBe('Range G#3 to C5. Open Now');
	expect(m.left).toBeCloseTo(20 / 48);
	expect(m.width).toBeCloseTo(16 / 48);
});

test('the open bar has the extremes, the band the song sits in and its span', () => {
	const m = rangeMeter(range, 0)!;
	expect(m.lo).toBeCloseTo(17 / 48);
	expect(m.hi).toBeCloseTo(38 / 48);
	expect(m.band).toBe('Alto');
	// Alto's own range, F3–F5, as now.md's `now-range` draws it.
	expect(m.zone.left).toBeCloseTo(17 / 48);
	expect(m.zone.width).toBeCloseTo(24 / 48);
	expect(s.octaves(m.octaves)).toBe('1.3 oct');
});

test('Key +2 shifts the readout, the block and the extremes by two semitones; widths and span hold', () => {
	const at0 = rangeMeter(range, 0)!;
	const at2 = rangeMeter(range, 2)!;
	expect(s.rangeValue(at2.low, at2.high)).toBe('A#3–D5');
	expect(at2.left - at0.left).toBeCloseTo(2 / 48);
	expect(at2.lo - at0.lo).toBeCloseTo(2 / 48);
	expect(at2.width).toBeCloseTo(at0.width);
	expect(at2.octaves).toBe(at0.octaves);
});

test('a shift past the axis clamps the block onto the bar', () => {
	const m = rangeMeter({ lowMidi: 70, highMidi: 84, p05Midi: 72, p95Midi: 82 }, 6)!;
	expect(m.left + m.width).toBeCloseTo(1);
	expect(m.hi).toBe(1);
	expect(m.high).toBe('E6');
});

test('no range data is no meter', () => {
	expect(rangeMeter(undefined, 2)).toBeNull();
});
