// ENC-NGSR-001 (NG-040 §4, §5; NEW-03): what narrows Search, one at a time, as `/api/library`'s artist or tag is. A
// crate (`?crate=`), a keyword (`?tag=`) or Sung before (`?sung=1`). The pure parts, so each rule is unit-tested once.
import type { Song } from '$lib/party/phone-view';

export type Scope = { kind: 'crate'; id: string } | { kind: 'tag'; tag: string } | { kind: 'sung' };

const KEYS = ['crate', 'tag', 'sung'] as const;

/** The scope the URL names; a crate wins over a tag, a tag over Sung before. */
export function scopeOf(params: URLSearchParams): Scope | null {
	const crate = params.get('crate')?.trim();
	if (crate) return { kind: 'crate', id: crate };
	const tag = params.get('tag')?.trim();
	if (tag) return { kind: 'tag', tag };
	return params.get('sung') === '1' ? { kind: 'sung' } : null;
}

/** `url` naming `scope` alone (or none), its other params kept. */
export function withScope(url: URL, scope: Scope | null): URL {
	for (const k of KEYS) url.searchParams.delete(k);
	if (scope?.kind === 'crate') url.searchParams.set('crate', scope.id);
	if (scope?.kind === 'tag') url.searchParams.set('tag', scope.tag);
	if (scope?.kind === 'sung') url.searchParams.set('sung', '1');
	return url;
}

/** A scope's songs a query keeps: its words in the title or the artist, case aside. No query keeps them all. */
export function inScope(songs: readonly Song[], q: string): Song[] {
	const n = q.trim().toLocaleLowerCase();
	if (!n) return [...songs];
	return songs.filter((s) => s.title.toLocaleLowerCase().includes(n) || s.artist.toLocaleLowerCase().includes(n));
}

/** shortcut: the first few artists; a "More" if a long list shows. */
export const ARTISTS_MAX = 20;

/** The canvas's Artists: each name once with its song count, most songs first, then A to Z; blank names left out.
 *  Case aside, "ABBA" and "Abba" are one artist, shown in its most common spelling (the first one seen on a tie). */
export function artistsOf(names: readonly string[]): { name: string; count: number }[] {
	const groups = new Map<string, { count: number; spellings: Map<string, number> }>();
	for (const raw of names) {
		const name = raw.trim();
		if (!name) continue;
		const key = name.toLocaleLowerCase();
		const g = groups.get(key) ?? { count: 0, spellings: new Map<string, number>() };
		g.count++;
		g.spellings.set(name, (g.spellings.get(name) ?? 0) + 1);
		groups.set(key, g);
	}
	return [...groups.values()]
		.map(({ count, spellings }) => ({
			name: [...spellings].reduce((best, s) => (s[1] > best[1] ? s : best))[0],
			count
		}))
		.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
		.slice(0, ARTISTS_MAX);
}

/** shortcut: a library with many tags shows the most-used few; a "More" chip if hosts tag widely. */
export const KEYWORDS_MAX = 8;

/** The Keywords chips after Sung before: the library's tags, most songs first, then A to Z. */
export function keywordsOf(facets: readonly { tag: string; count: number }[]): string[] {
	return [...facets]
		.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
		.slice(0, KEYWORDS_MAX)
		.map((f) => f.tag);
}
