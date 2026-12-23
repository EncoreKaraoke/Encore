// Deezer (#6103): editorial playlists and genre charts, no key.
// Terms (https://developers.deezer.com/termsofuse, "Last updated: 27 October 2026"): use is "limited to the private,
// personal and non-commercial purpose(s)", "not authorised … to make any local copy of any Content", and "shall not
// combine any Content with visual or audiovisual images". So lists stay in memory for an hour, and nothing here is
// for the TV's lyrics screen. Rate limits are not published (the API reference needs a login): the host's default
// rate applies.
import { ProviderError, type ExternalTrack, type ListProvider, type ProviderList } from '../types';

const API = 'https://api.deezer.com';
const LIMIT = 50;

interface DzTrack {
	title?: string;
	duration?: number;
	isrc?: string;
	link?: string;
	artist?: { name?: string };
}

/** A 200 whose body is `{ error }` is a refusal (a bad id, or a quota): never retried here. */
function body<T>(raw: unknown): T {
	if (!raw || typeof raw !== 'object' || 'error' in raw) throw new ProviderError('refused');
	return raw as T;
}

const tracksOf = (rows: DzTrack[] | undefined): ExternalTrack[] =>
	(rows ?? []).flatMap((t) =>
		t.title && t.artist?.name
			? [
					{
						title: t.title,
						artist: t.artist.name,
						...(t.duration ? { durationSec: t.duration } : {}),
						...(t.isrc ? { isrc: t.isrc } : {}),
						sourceUrl: t.link ?? 'https://www.deezer.com'
					}
				]
			: []
	);

export const provider: ListProvider = {
	info: {
		id: 'deezer',
		name: 'Deezer',
		hosts: ['api.deezer.com'],
		capabilities: { kinds: ['editorial', 'chart'], byTag: false, byRegion: false, trackIds: ['isrc', 'duration'] },
		auth: { kind: 'none', env: [], required: false },
		limits: {},
		terms: {
			listTtlSec: 3600,
			persist: false,
			images: true,
			attribution: { text: 'Deezer', url: 'https://www.deezer.com', linkEachTrack: false },
			termsUrl: 'https://developers.deezer.com/termsofuse'
		}
	},

	async browse(q, ctx) {
		const out: ProviderList[] = [];
		if (!q.kind || q.kind === 'editorial') {
			const res = body<{
				data?: { id?: number; title?: string; nb_tracks?: number; link?: string; picture_medium?: string }[];
			}>(await ctx.get(`${API}/chart/0/playlists?limit=${q.limit}`));
			for (const p of res.data ?? [])
				if (p.id && p.title)
					out.push({
						key: `playlist:${p.id}`,
						kind: 'editorial',
						title: p.title,
						sourceUrl: p.link ?? `https://www.deezer.com/playlist/${p.id}`,
						...(p.picture_medium ? { art: p.picture_medium } : {}),
						...(p.nb_tracks ? { trackCount: p.nb_tracks } : {})
					});
		}
		if (!q.kind || q.kind === 'chart') {
			const res = body<{ data?: { id?: number; name?: string; picture_medium?: string }[] }>(
				await ctx.get(`${API}/genre`)
			);
			for (const g of (res.data ?? []).slice(0, q.limit))
				if (typeof g.id === 'number' && g.name)
					out.push({
						key: `chart:${g.id}`,
						kind: 'chart',
						title: g.name,
						sourceUrl: 'https://www.deezer.com/charts',
						...(g.picture_medium ? { art: g.picture_medium } : {})
					});
		}
		return out.slice(0, q.limit);
	},

	async tracks(key, ctx) {
		const playlist = /^playlist:(\d{1,20})$/.exec(key);
		if (playlist) {
			const p = body<{
				id?: number;
				title?: string;
				link?: string;
				picture_medium?: string;
				tracks?: { data?: DzTrack[] };
			}>(await ctx.get(`${API}/playlist/${playlist[1]}`));
			const tracks = tracksOf(p.tracks?.data).slice(0, LIMIT);
			return {
				list: {
					key,
					kind: 'editorial',
					title: p.title ?? 'Deezer',
					sourceUrl: p.link ?? `https://www.deezer.com/playlist/${playlist[1]}`,
					...(p.picture_medium ? { art: p.picture_medium } : {}),
					trackCount: tracks.length
				},
				tracks
			};
		}
		const chart = /^chart:(\d{1,10})$/.exec(key);
		if (!chart) return null;
		const genre = body<{ name?: string; picture_medium?: string }>(await ctx.get(`${API}/genre/${chart[1]}`));
		const rows = body<{ data?: DzTrack[] }>(await ctx.get(`${API}/chart/${chart[1]}/tracks?limit=${LIMIT}`));
		const tracks = tracksOf(rows.data);
		return {
			list: {
				key,
				kind: 'chart',
				title: genre.name ?? 'Deezer chart',
				sourceUrl: 'https://www.deezer.com/charts',
				...(genre.picture_medium ? { art: genre.picture_medium } : {}),
				trackCount: tracks.length
			},
			tracks
		};
	}
};
