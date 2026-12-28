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

/** shortcut: a library with many tags shows the most-used few; a "More" chip if hosts tag widely. */
export const KEYWORDS_MAX = 8;

/** The Keywords chips after Sung before: the library's tags, most songs first, then A to Z. */
export function keywordsOf(facets: readonly { tag: string; count: number }[]): string[] {
	return [...facets]
		.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
		.slice(0, KEYWORDS_MAX)
		.map((f) => f.tag);
}
