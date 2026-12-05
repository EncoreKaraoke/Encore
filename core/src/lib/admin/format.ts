// A-23 §8 `admin.common.dur.*`: seconds as the admin reads them, the prototype's rule (admin.js:37-44).
import { t } from '$lib/copy/en-admin';

/** "42 s", "3 min", "3 min 5 s", "1 h 2 min"; "–" for nothing to show. */
export function dur(sec: number | null | undefined): string {
	const d = t.admin.common.dur;
	if (sec == null || !Number.isFinite(sec)) return d.none;
	const s = Math.round(sec);
	if (s < 60) return d.s(s);
	const m = Math.floor(s / 60);
	if (m < 60) return s % 60 ? d.ms(m, s % 60) : d.m(m);
	return d.hm(Math.floor(m / 60), m % 60);
}

const two = (n: number) => String(n).padStart(2, '0');
/** When an attempt ran (admin.js `when`): "Today 21:40" within a day, else "Tue 1 Dec, 21:40". */
export function whenText(iso: string, now: number): string {
	const d = new Date(iso);
	const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
	if (now - d.getTime() < 86_400_000) return t.admin.common.when.today(clock);
	const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
	return t.admin.common.when.day(day, clock);
}
