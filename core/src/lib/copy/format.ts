// AR-36: ordinals and plurals for the copy catalogues. ASCII only, because en-tv.ts uses it too (AR-37).

const ORD = new Intl.PluralRules('en', { type: 'ordinal' });
const SUFFIX: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' };

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 11 -> "11th". */
export function ord(n: number): string {
	return `${n}${SUFFIX[ORD.select(n)]}`;
}

const CARD = new Intl.PluralRules('en');

/** plural(1, 'song', 'songs') -> "1 song"; plural(3, ...) -> "3 songs". */
export function plural(n: number, one: string, other: string): string {
	return `${n} ${CARD.select(n) === 'one' ? one : other}`;
}

/** A song as "Title, Artist" in a control's name, or the title alone when it has no artist (no dangling comma). */
export function byArtist(title: string, artist: string): string {
	return artist ? `${title}, ${artist}` : title;
}

/** Seconds as m:ss ("0:14", "3:05"). */
export function mmss(sec: number): string {
	const s = Math.max(0, Math.floor(sec));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
