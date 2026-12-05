// C-07 Night phases, the pure parts: phase times as a clock, and the time steppers' ranges (D-31, D-43). A time is
// minutes after the night's local midnight and may run past 1440 (00:30 is 1470); a stepper counts half-hours.

/** "22:00", "00:30": minutes after midnight on a 24-hour clock, past midnight wrapping round. */
export function hm(minutes: number): string {
	const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
	return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** C-07 §4: Peak from 19:00 to 02:00, late night from an hour after peak to 03:00, in half-hours. */
export const PEAK_STEPS = { min: 38, max: 52 } as const;
export const LATE_MAX_STEP = 54;
export const lateMinStep = (peakAt: number) => Math.round(peakAt / 30) + 2;

/** A new Peak time, and late night pushed along when it would no longer be an hour after it. */
export function peakPatch(peakAt: number, lateAt: number): { phasePeakAt: number; phaseLateAt?: number } {
	const late = Math.min(Math.max(lateAt, peakAt + 60), LATE_MAX_STEP * 30);
	return late === lateAt ? { phasePeakAt: peakAt } : { phasePeakAt: peakAt, phaseLateAt: late };
}
