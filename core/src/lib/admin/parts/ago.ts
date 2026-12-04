// "last seen {ago}" for the admin (admin.js:45-51): just now under a minute, then minutes, hours and minutes, days.
import { t } from '$lib/copy/en-admin';

const MIN = 60_000;

export function agoText(iso: string, now: number): string {
	const mins = Math.max(0, Math.floor((now - Date.parse(iso)) / MIN));
	const a = t.admin.common.ago;
	if (mins < 1) return a.now;
	if (mins < 60) return a.min(mins);
	if (mins < 24 * 60) return a.hours(Math.floor(mins / 60), mins % 60);
	return a.days(Math.floor(mins / (24 * 60)));
}
