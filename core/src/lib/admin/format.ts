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
