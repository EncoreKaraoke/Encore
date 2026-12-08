// D-36's song detail, through the typed client (AR-27), and the name a sheet's sub line shows for a song.
import type { SongDetail } from '$lib/contract';
import { api, type ApiResult } from '$lib/party/api';
import { party } from '$lib/party/store.svelte';

export type SongName = { title: string; artist: string };

/** `GET /api/songs/:id`: the song, where it is saved, and for one the box can't make, its alternatives. */
export const songDetail = (id: string): Promise<ApiResult<SongDetail>> =>
	api.get<SongDetail>(`/api/songs/${encodeURIComponent(id)}`);

// A song's title and artist never change, so a fetched name is kept for the page's life.
const names = new Map<string, SongName>();

/** The song's name: the store's copy while it holds one, else the detail's, fetched once. Null when it can't be had. */
export async function songName(id: string): Promise<SongName | null> {
	const known = party.songs.get(id) ?? names.get(id);
	if (known) return { title: known.title, artist: known.artist };
	const res = await songDetail(id);
	if (!res.ok) return null;
	const name = { title: res.data.song.title, artist: res.data.song.artist };
	names.set(id, name);
	return name;
}
