// ENC-NGSR-005: one artist's songs, read from the catalog as search's library part reads it. An artist with no song
// here is the page's 404 (S-03); not joined, or a read that threw, is the error line.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { ArtistSongs } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { artistSongs } from '$lib/server/songs/catalog';
import { tryRead } from '$lib/server/reads/result';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	if ((await event.parent()).starting) return whileStarting();
	const singerId = event.locals.caller.singer?.id;
	// Wrapped, so an artist with no songs (null) is told apart from a read that threw (tryRead's null).
	const read = singerId ? tryRead(event, () => ({ found: artistSongs(getApp(), event.params.name, singerId) })) : null;
	if (read && !read.found) error(404, 'not_found');
	const artist: ArtistSongs | null = read?.found ?? null;
	return { artist };
};
