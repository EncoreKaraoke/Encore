// #6103: the three adapters read their recorded replies (fixtures.ts), never the network: what each asks for, what
// it makes of the answer, and how it reads a provider's error body.
import { test, expect } from 'bun:test';
import { provider as deezer } from '$lib/server/lists/providers/deezer';
import { provider as listenbrainz } from '$lib/server/lists/providers/listenbrainz';
import { provider as lastfm } from '$lib/server/lists/providers/lastfm';
import { ProviderError, type ProviderCtx } from '$lib/server/lists/types';
import { DEEZER, LASTFM, LISTENBRAINZ } from './fixtures';

/** A ctx answering from `replies` by path (Last.fm by `method`), recording each URL and its headers. */
function ctx(replies: Record<string, unknown>, keys: Record<string, string> = {}, byMethod = false) {
	const asked: { url: URL; headers?: Record<string, string> }[] = [];
	const c: ProviderCtx = {
		key: (n) => keys[n],
		get: async (raw, headers) => {
			const url = new URL(raw);
			asked.push({ url, headers });
			const at = byMethod ? (url.searchParams.get('method') ?? '') : url.pathname;
			if (!(at in replies)) throw new ProviderError('refused');
			return replies[at];
		}
	};
	return { c, asked };
}

const why = async (p: Promise<unknown>) =>
	p.then(
		() => 'answered',
		(e: ProviderError) => e.why
	);

test('Deezer: editorial playlists and genre charts, then a playlist and a chart with their tracks', async () => {
	const { c, asked } = ctx(DEEZER);
	const lists = await deezer.browse({ limit: 10 }, c);
	expect(lists.map((l) => [l.key, l.kind, l.title])).toEqual([
		['playlist:8454338222', 'editorial', 'Christmas Hits'],
		['playlist:3773404202', 'editorial', 'Christmas Classics'],
		['chart:0', 'chart', 'All'],
		['chart:132', 'chart', 'Pop'],
		['chart:16', 'chart', 'Asian Music']
	]);
	expect(lists[0]).toMatchObject({ trackCount: 50, art: expect.stringContaining('dzcdn.net') });
	expect(asked.every((a) => a.url.hostname === 'api.deezer.com')).toBe(true);
	const chart = await deezer.tracks('chart:0', c);
	expect(chart!.list).toMatchObject({ key: 'chart:0', kind: 'chart', title: 'All', trackCount: 2 });
	expect(chart!.tracks).toEqual([
		{ title: 'GO!', artist: 'CORTIS', durationSec: 170, sourceUrl: 'https://www.deezer.com/track/3540344801' },
		{ title: 'Golden', artist: 'HUNTR/X', durationSec: 192, sourceUrl: 'https://www.deezer.com/track/3412534581' }
	]);
	const pl = await deezer.tracks('playlist:8454338222', c);
	expect(pl!.tracks[0]).toMatchObject({ title: 'Golden', isrc: 'QZTB92500001' });
});

test('Deezer: an error body is a refusal; a key that is not one of its shapes is no list, and nothing is asked', async () => {
	const { c, asked } = ctx(DEEZER);
	expect(await why(deezer.tracks('playlist:1', c))).toBe('refused');
	const before = asked.length;
	expect(await deezer.tracks('playlist:../../user/1', c)).toBeNull();
	expect(await deezer.tracks('nope', c)).toBeNull();
	expect(asked).toHaveLength(before);
});

test('ListenBrainz: the week chart with no token; MBIDs kept, a null one dropped', async () => {
	const { c, asked } = ctx(LISTENBRAINZ);
	expect((await listenbrainz.browse({ limit: 10, tag: 'k-pop' }, c)).map((l) => l.key)).toEqual(['chart:week']);
	const week = await listenbrainz.tracks('chart:week', c);
	expect(week!.tracks).toEqual([
		{
			title: 'SWIM',
			artist: 'BTS',
			mbid: '6f33dc05-cdc0-4a2f-8039-e8fed082eec6',
			sourceUrl: 'https://musicbrainz.org/recording/6f33dc05-cdc0-4a2f-8039-e8fed082eec6'
		},
		{
			title: 'Love is Blind (Feat. Jung Kook of BTS)',
			artist: 'CODE KUNST, Jung Kook',
			sourceUrl: 'https://listenbrainz.org'
		}
	]);
	expect(asked[0]!.url.searchParams.get('range')).toBe('week');
	expect(asked[0]!.headers?.authorization).toBeUndefined();
});

test('ListenBrainz: a tag list needs the token, sends it as `Token`, and reads JSPF (ms durations, list identifiers)', async () => {
	const none = ctx(LISTENBRAINZ);
	expect(await why(listenbrainz.tracks('tag:k-pop', none.c))).toBe('no_key');
	const { c, asked } = ctx(LISTENBRAINZ, { LISTENBRAINZ_TOKEN: 't0ken' });
	expect((await listenbrainz.browse({ limit: 10, kind: 'tag', tag: 'k-pop' }, c)).map((l) => l.key)).toEqual([
		'tag:k-pop'
	]);
	const tag = await listenbrainz.tracks('tag:k-pop', c);
	expect(asked[0]!.headers).toEqual({ authorization: 'Token t0ken' });
	expect(asked[0]!.url.searchParams.get('prompt')).toBe('tag:(k-pop)');
	expect(tag!.tracks).toEqual([
		{
			title: 'Dynamite',
			artist: 'BTS',
			durationSec: 199,
			mbid: '0b2b9c1e-0a8e-4a0c-8e4b-1b2c3d4e5f60',
			sourceUrl: 'https://musicbrainz.org/recording/0b2b9c1e-0a8e-4a0c-8e4b-1b2c3d4e5f60'
		},
		{ title: 'Gee', artist: "Girls' Generation", sourceUrl: 'https://listenbrainz.org' }
	]);
	expect(await listenbrainz.tracks('tag:a)(b', c)).toBeNull();
});

test('Last.fm: tag, country and world lists, the key as api_key, a zero duration left out, no images', async () => {
	const { c, asked } = ctx(LASTFM, { LASTFM_API_KEY: 'k3y' }, true);
	const lists = await lastfm.browse({ limit: 10, tag: 'city pop', region: 'jp' }, c);
	expect(lists.map((l) => [l.key, l.title])).toEqual([
		['tag:city pop', 'city pop'],
		['geo:JP', 'Japan']
	]);
	expect((await lastfm.browse({ limit: 10 }, c)).map((l) => l.key)).toEqual(['chart:top']);
	const tag = await lastfm.tracks('tag:city pop', c);
	expect(tag!.tracks.map((t) => [t.title, t.artist, t.durationSec])).toEqual([
		['Plastic Love', 'Mariya Takeuchi', 293],
		['Stay with Me', 'Miki Matsubara', undefined]
	]);
	expect(tag!.tracks[0]!.sourceUrl).toStartWith('https://www.last.fm/music/');
	expect(JSON.stringify(tag)).not.toContain('lastfm.freetls');
	const geo = await lastfm.tracks('geo:JP', c);
	expect(geo!.tracks[0]).toMatchObject({ title: 'Idol', mbid: 'a5b0c1d2-0000-4000-8000-000000000001' });
	expect(asked.at(-1)!.url.searchParams.get('country')).toBe('Japan');
	expect(asked.at(-1)!.url.searchParams.get('api_key')).toBe('k3y');
	expect(await lastfm.tracks('geo:ZZ', c)).toBeNull();
	expect(await lastfm.tracks('geo:QQ', c)).toBeNull();
	expect(await lastfm.tracks('geo:jp', c)).toBeNull();
	expect(lastfm.info.terms.images).toBe(false);
});

test('Last.fm: no key is no_key before anything is asked; its error codes map to rate_limited, no_key or refused', async () => {
	const none = ctx(LASTFM, {}, true);
	expect(await why(lastfm.tracks('chart:top', none.c))).toBe('no_key');
	expect(none.asked).toEqual([]);
	for (const [code, want] of [
		[29, 'rate_limited'],
		[10, 'no_key'],
		[26, 'no_key'],
		[33, 'no_key'],
		[6, 'refused']
	] as const) {
		const { c } = ctx({ 'chart.gettoptracks': { error: code, message: 'x' } }, { LASTFM_API_KEY: 'k' }, true);
		expect(await why(lastfm.tracks('chart:top', c))).toBe(want);
	}
});

test('each adapter names only its own hosts, and Last.fm and ListenBrainz keep to their published rates', () => {
	expect(deezer.info.hosts).toEqual(['api.deezer.com']);
	expect(listenbrainz.info.hosts).toEqual(['api.listenbrainz.org']);
	expect(lastfm.info.hosts).toEqual(['ws.audioscrobbler.com']);
	expect(listenbrainz.info.limits.perSecond).toBe(1);
	expect(lastfm.info.limits).toEqual({ perSecond: 2, perMonth: 50_000 });
	expect(lastfm.info.terms.maxCacheBytes).toBe(50_000_000);
	expect(lastfm.info.auth).toMatchObject({ required: true, env: ['LASTFM_API_KEY'] });
});
