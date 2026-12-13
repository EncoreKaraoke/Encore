// D-08's playlists read (#5577), for `/api/me/playlists` and G-05 Discover's load.
import type { PlaylistSummary } from '$lib/contract';
import { getApp } from '../app';
import { historyOwnerOf } from '../http/caller';
import { fixtureFirst } from '../reads/fixture-first';
import { readFail, readOk, type Read, type ReadEvent } from '../reads/result';
import { summaries } from './service';

/** The caller's playlists, newest change first; `songId` marks the item that holds that song (G-15). */
export function playlistList(event: ReadEvent, songId: string | null): Read<PlaylistSummary[]> {
	return fixtureFirst(event, { kind: 'playlists', songId }, () => {
		const who = historyOwnerOf(event.locals.caller);
		if (!who) return readFail(401, 'not_joined');
		const app = getApp();
		return readOk(summaries(app, who.owner.singerId, app.playlists.listFor(who.owner), songId ?? undefined));
	});
}
