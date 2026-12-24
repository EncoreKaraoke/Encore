// NEW-02: a song's vocal range as the Range readout, its mini bar and the open bar draw it, at the key the room set.
import {
	AXIS_HIGH_MIDI,
	AXIS_LOW_MIDI,
	midiToNoteName,
	rangeBarFractions,
	rangeOctaves,
	voiceBandFor,
	type VocalRange
} from '$lib/contract';

export interface RangeMeter {
	/** The 5th and 95th percentile notes, as `rangeLabel` prints them ("G#3", "C5"). */
	low: string;
	high: string;
	/** The 5th–95th block on the C2–C6 axis, as fractions of it, clamped so a shifted range stays on the bar. */
	left: number;
	width: number;
	/** The extremes (lowest and highest sung note), as fractions of the axis. */
	lo: number;
	hi: number;
	/** The voice band the song sits in at this key, and its display zone on the axis. */
	band: string;
	zone: { left: number; width: number };
	/** The block's span in octaves, one decimal ("1.3"). */
	octaves: number;
}

const SPAN = AXIS_HIGH_MIDI - AXIS_LOW_MIDI;

/** `keyShift` semitones up or down moves the notes, the block and the band together; absent range is none. */
export function rangeMeter(range: VocalRange | undefined, keyShift: number): RangeMeter | null {
	const f = rangeBarFractions(range, keyShift);
	const band = voiceBandFor(range, keyShift);
	if (!range || !f || !band) return null;
	const shift = Math.trunc(keyShift);
	// The band's own range (Alto F3–F5), as now.md draws it, not the narrow non-overlapping display slice.
	const z = { lowMidi: Math.max(band.lowMidi, AXIS_LOW_MIDI), highMidi: Math.min(band.highMidi, AXIS_HIGH_MIDI) };
	return {
		low: midiToNoteName(range.p05Midi + shift),
		high: midiToNoteName(range.p95Midi + shift),
		left: f.blockLo,
		width: f.blockHi - f.blockLo,
		lo: f.lo,
		hi: f.hi,
		band: band.label,
		zone: { left: (z.lowMidi - AXIS_LOW_MIDI) / SPAN, width: (z.highMidi - z.lowMidi) / SPAN },
		octaves: rangeOctaves(range)!
	};
}
