// Last.fm (#6103): top tracks of a tag, a country or the world. These are virtual lists: no playlist object.
// Terms (https://www.last.fm/api/tos): "you are required to have an active Pro account"; "must not exceed an average
// of two requests per second over any rolling five-minute period and no more than 50,000 requests per calendar month";
// storage "not exceeding 50 MB in total at any time", no "permanent or static copy"; the licence "excludes all
// images, artwork, audio recordings"; credit with links to Last.fm. So: off without a key, no art, 50 MB, an hour.
// Methods: tag.getTopTracks, geo.getTopTracks (an ISO 3166-1 country name), chart.getTopTracks; error 29 is "Rate
// limit exceeded" (https://www.last.fm/api/show/tag.getTopTracks).
import { ProviderError, type ExternalTrack, type ListProvider, type ProviderList } from '../types';

const API = 'https://ws.audioscrobbler.com/2.0/';
const KEY = 'LASTFM_API_KEY';
const LIMIT = 50;
const TAG = /^[\p{L}\p{N}][\p{L}\p{N} &'-]{0,39}$/u;
const REGION = /^[A-Z]{2}$/;
// fallback none: a code with no name (QQ) is undefined, not itself. ZZ is CLDR's "Unknown Region", no country.
const countries = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

interface FmTrack {
	name?: string;
	duration?: string | number;
	mbid?: string;
	url?: string;
	artist?: { name?: string } | string;
}

const chartList: ProviderList = {
	key: 'chart:top',
	kind: 'chart',
	title: 'Top tracks',
	sourceUrl: 'https://www.last.fm/charts'
};
const tagList = (tag: string): ProviderList => ({
	key: `tag:${tag}`,
	kind: 'tag',
	title: tag,
	tag,
	sourceUrl: `https://www.last.fm/tag/${encodeURIComponent(tag)}/tracks`
});
const geoList = (cc: string): ProviderList => ({
	key: `geo:${cc}`,
	kind: 'chart',
	title: countries.of(cc) ?? cc,
	region: cc,
	sourceUrl: 'https://www.last.fm/charts'
});

/** The list a key names, or null. */
function listOf(key: string): ProviderList | null {
	if (key === chartList.key) return chartList;
	if (key.startsWith('tag:') && TAG.test(key.slice(4))) return tagList(key.slice(4));
	const cc = key.startsWith('geo:') ? key.slice(4) : '';
	return REGION.test(cc) && cc !== 'ZZ' && countries.of(cc) ? geoList(cc) : null;
}

function methodOf(list: ProviderList): Record<string, string> {
	if (list.tag) return { method: 'tag.gettoptracks', tag: list.tag };
	if (list.region) return { method: 'geo.gettoptracks', country: countries.of(list.region)! };
	return { method: 'chart.gettoptracks' };
}

export const provider: ListProvider = {
	info: {
		id: 'lastfm',
		name: 'Last.fm',
		hosts: ['ws.audioscrobbler.com'],
		capabilities: { kinds: ['tag', 'chart'], byTag: true, byRegion: true, trackIds: ['mbid', 'duration'] },
		auth: { kind: 'apiKey', env: [KEY], required: true },
		limits: { perSecond: 2, perMonth: 50_000 },
		terms: {
			listTtlSec: 3600,
			persist: false,
			maxCacheBytes: 50_000_000,
			images: false,
			attribution: { text: 'Powered by AudioScrobbler and Last.fm', url: 'https://www.last.fm', linkEachTrack: true },
			termsUrl: 'https://www.last.fm/api/tos'
		}
	},

	async browse(q) {
		const out: ProviderList[] = [];
		if (!q.kind || q.kind === 'tag') if (q.tag && TAG.test(q.tag)) out.push(tagList(q.tag));
		if (!q.kind || q.kind === 'chart') {
			const geo = q.region ? listOf(`geo:${q.region.toUpperCase()}`) : null;
			out.push(geo ?? chartList);
		}
		return out.slice(0, q.limit);
	},

	async tracks(key, ctx) {
		const list = listOf(key);
		if (!list) return null;
		const apiKey = ctx.key(KEY);
		if (!apiKey) throw new ProviderError('no_key');
		const params = new URLSearchParams({ ...methodOf(list), api_key: apiKey, format: 'json', limit: String(LIMIT) });
		const res = (await ctx.get(`${API}?${params}`)) as {
			error?: number;
			tracks?: { track?: FmTrack[] };
			toptracks?: { track?: FmTrack[] };
		};
		if (res.error === 29) throw new ProviderError('rate_limited');
		// 10 bad key, 26 suspended, 32/33 not Pro: the key can't be used.
		if (res.error === 10 || res.error === 26 || res.error === 32 || res.error === 33) throw new ProviderError('no_key');
		if (res.error) throw new ProviderError('refused');
		const rows = res.tracks?.track ?? res.toptracks?.track ?? [];
		const tracks: ExternalTrack[] = rows.flatMap((t) => {
			const artist = typeof t.artist === 'string' ? t.artist : t.artist?.name;
			if (!t.name || !artist) return [];
			const sec = Number(t.duration);
			return [
				{
					title: t.name,
					artist,
					...(sec > 0 ? { durationSec: sec } : {}),
					...(t.mbid ? { mbid: t.mbid } : {}),
					sourceUrl: t.url ?? list.sourceUrl
				}
			];
		});
		return { list: { ...list, trackCount: tracks.length }, tracks };
	}
};
