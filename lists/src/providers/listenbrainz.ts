// ListenBrainz (#6103): this week's most-listened recordings, and with a user token LB Radio's tag lists.
// Limits (https://listenbrainz.readthedocs.io/en/latest/users/api/index.html): "never make more than ONE call per
// second"; the token rides as "Authorization: Token <token>"; the host holds to its X-RateLimit-* headers. Data:
// MusicBrainz core data "is licensed under the CC0"
// (https://musicbrainz.org/doc/About/Data_License); the non-commercial tier is free
// (https://metabrainz.org/supporters/account-type). LB Radio's reply is a JSPF playlist (https://musicbrainz.org/doc/jspf).
import { ProviderError, type ExternalTrack, type ListProvider, type ProviderList } from '../types';

const API = 'https://api.listenbrainz.org/1';
const TOKEN = 'LISTENBRAINZ_TOKEN';
const LIMIT = 50;
/** A tag as LB Radio's prompt takes it: letters of any script, digits, spaces, `-`, `&` and `'`. */
const TAG = /^[\p{L}\p{N}][\p{L}\p{N} &'-]{0,39}$/u;

const mbidIn = (id: unknown): string | undefined => {
	const all = Array.isArray(id) ? id : [id];
	for (const x of all) {
		const m = typeof x === 'string' ? /musicbrainz\.org\/recording\/([0-9a-f-]{36})/.exec(x) : null;
		if (m) return m[1];
	}
	return undefined;
};

const recordingUrl = (mbid: string | undefined) =>
	mbid ? `https://musicbrainz.org/recording/${mbid}` : 'https://listenbrainz.org';

const weekList: ProviderList = {
	key: 'chart:week',
	kind: 'chart',
	title: 'Top this week',
	sourceUrl: 'https://listenbrainz.org/statistics/'
};

const tagList = (tag: string): ProviderList => ({
	key: `tag:${tag}`,
	kind: 'tag',
	title: tag,
	tag,
	sourceUrl: `https://listenbrainz.org/explore/lb-radio/?prompt=${encodeURIComponent(`tag:(${tag})`)}`
});

export const provider: ListProvider = {
	info: {
		id: 'listenbrainz',
		name: 'ListenBrainz',
		hosts: ['api.listenbrainz.org'],
		capabilities: { kinds: ['chart', 'tag'], byTag: true, byRegion: false, trackIds: ['mbid', 'duration'] },
		auth: { kind: 'userToken', env: [TOKEN], required: false, unlocks: ['tag'] },
		limits: { perSecond: 1 },
		terms: {
			listTtlSec: 6 * 3600,
			persist: true,
			// The data is CC0 (above): a week-old chart beats none while it is down.
			staleSec: 7 * 86_400,
			images: true,
			attribution: { text: 'ListenBrainz', url: 'https://listenbrainz.org', linkEachTrack: false },
			termsUrl: 'https://metabrainz.org/social-contract'
		}
	},

	async browse(q, ctx) {
		const out: ProviderList[] = [];
		if (!q.kind || q.kind === 'chart') out.push(weekList);
		if ((!q.kind || q.kind === 'tag') && q.tag && TAG.test(q.tag) && ctx.key(TOKEN)) out.push(tagList(q.tag));
		return out.slice(0, q.limit);
	},

	async tracks(key, ctx) {
		if (key === weekList.key) {
			const res = (await ctx.get(`${API}/stats/sitewide/recordings?count=${LIMIT}&range=week`)) as {
				payload?: { recordings?: { track_name?: string; artist_name?: string; recording_mbid?: string | null }[] };
			};
			const tracks: ExternalTrack[] = (res.payload?.recordings ?? []).flatMap((r) =>
				r.track_name && r.artist_name
					? [
							{
								title: r.track_name,
								artist: r.artist_name,
								...(r.recording_mbid ? { mbid: r.recording_mbid } : {}),
								sourceUrl: recordingUrl(r.recording_mbid ?? undefined)
							}
						]
					: []
			);
			return { list: { ...weekList, trackCount: tracks.length }, tracks };
		}
		const tag = key.startsWith('tag:') ? key.slice(4) : '';
		if (!TAG.test(tag)) return null;
		const token = ctx.key(TOKEN);
		if (!token) throw new ProviderError('no_key');
		const prompt = encodeURIComponent(`tag:(${tag})`);
		const res = (await ctx.get(`${API}/explore/lb-radio?prompt=${prompt}&mode=easy`, {
			authorization: `Token ${token}`
		})) as {
			payload?: {
				jspf?: {
					playlist?: { track?: { title?: string; creator?: string; identifier?: unknown; duration?: number }[] };
				};
			};
		};
		const tracks: ExternalTrack[] = (res.payload?.jspf?.playlist?.track ?? []).slice(0, LIMIT).flatMap((t) => {
			if (!t.title || !t.creator) return [];
			const mbid = mbidIn(t.identifier);
			// JSPF follows XSPF: a duration is in milliseconds.
			const durationSec = typeof t.duration === 'number' && t.duration > 0 ? Math.round(t.duration / 1000) : undefined;
			return [
				{
					title: t.title,
					artist: t.creator,
					...(durationSec ? { durationSec } : {}),
					...(mbid ? { mbid } : {}),
					sourceUrl: recordingUrl(mbid)
				}
			];
		});
		return { list: { ...tagList(tag), trackCount: tracks.length }, tracks };
	}
};
