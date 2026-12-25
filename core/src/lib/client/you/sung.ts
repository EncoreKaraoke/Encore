// you-song's "last on Fri": the weekday within the last week, else the date ("12 Dec", kept on one line).
const DAY_MS = 86_400_000;

export function lastOn(at: number, now: number): string {
	const o: Intl.DateTimeFormatOptions =
		now - at < 6 * DAY_MS ? { weekday: 'short' } : { day: 'numeric', month: 'short' };
	return new Date(at).toLocaleDateString('en-GB', o).replace(' ', '\u00a0');
}
