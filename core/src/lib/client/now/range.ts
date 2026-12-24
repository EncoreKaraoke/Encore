// NEW-02: a song's vocal range as the Range readout and its mini bar draw it, at the key the room set.
import { AXIS_HIGH_MIDI, AXIS_LOW_MIDI, midiToNoteName, type VocalRange } from '$lib/contract';

export interface RangeMeter {
	/** The 5th and 95th percentile notes, as `rangeLabel` prints them ("G#3", "C5"). */
	low: string;
	high: string;
	/** The block on the C2–C6 axis, as fractions of it, clamped so a shifted range stays on the bar. */
	left: number;
	width: number;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** `keyShift` semitones up or down moves the notes and the block together; absent range is none. */
export function rangeMeter(range: VocalRange | undefined, keyShift: number): RangeMeter | null {
	if (!range) return null;
	const shift = Math.trunc(keyShift);
	const span = AXIS_HIGH_MIDI - AXIS_LOW_MIDI;
	const lo = clamp((range.p05Midi + shift - AXIS_LOW_MIDI) / span);
	const hi = clamp((range.p95Midi + shift - AXIS_LOW_MIDI) / span);
	return {
		low: midiToNoteName(range.p05Midi + shift),
		high: midiToNoteName(range.p95Midi + shift),
		left: lo,
		width: hi - lo
	};
}
