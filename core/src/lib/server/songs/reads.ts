// D-36's reads (#5577): Surprise me, for `/api/room/surprise` and G-05 Discover's load (whether the button shows), and
// a song's detail, for `/api/songs/{mediaId}` and G-28's load (whether the song is known); an artist's songs.
import type { ArtistSongs, Song, SongDetail } from '$lib/contract';
import { getApp } from '../app';
import { roomCallerOf } from '../http/caller';
import { localFixtureCaller } from '../loopback';
import { fixtureFirst } from '../reads/fixture-first';
import { readFail, readOk, type Read, type ReadEvent } from '../reads/result';
import { artistSongs, songDetail, surprise } from './catalog';
import { missedSong } from './http';

/** A small seeded generator (mulberry32): the same seed, the same picks. */
function seeded(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** One ready song, uniformly at random, that is not on stage, in the line or sung tonight, and not `not`; `song: null`
 *  when fewer than 3 qualify. `seed` makes the pick repeatable, only in a fixture build from loopback (D-32). Joined. */
export function surpriseRead(event: ReadEvent, not: string | null, seed: string | null): Read<{ song: Song | null }> {
	return fixtureFirst(event, { kind: 'surprise', not, seed }, () => {
		const c = roomCallerOf(event.locals.caller);
		if (!c) return readFail(401, 'not_joined');
		let random = Math.random;
		if (seed !== null) {
			if (!localFixtureCaller(event) || !/^\d{1,10}$/.test(seed)) return readFail(400, 'bad_request');
			random = seeded(Number(seed));
		}
		const song = surprise(getApp(), { singerId: c.me.id, owner: c.owner }, not, random);
		return readOk({ song: song ?? null });
	});
}

/** D-36's song detail read, for `/api/songs/{mediaId}` and G-28's cold load: the song whatever its state, the
 *  caller's playlists that hold it, and three ready alternatives for one that can't be made. Joined; a miss is
 *  `404`, or `503 starting` while boot is still putting songs back (#3451). */
export function songRead(event: ReadEvent, id: string): Read<SongDetail> {
	return fixtureFirst(event, { kind: 'song', id }, () => {
		const c = roomCallerOf(event.locals.caller);
		if (!c) return readFail(401, 'not_joined');
		const app = getApp();
		const detail = songDetail(app, { singerId: c.me.id, owner: c.owner }, id);
		return detail ? readOk(detail) : missedSong(app);
	});
}

/** ENC-NGSR-005's artist list, for `/api/songs/artist/{name}`: their songs here, ready ones first. Joined; an artist
 *  with no song here is `404`. shortcut: no fixture room answers it, so a preview's list is the real box's. */
export function artistRead(event: ReadEvent, name: string): Read<ArtistSongs> {
	const c = roomCallerOf(event.locals.caller);
	if (!c) return readFail(401, 'not_joined');
	const app = getApp();
	const list = artistSongs(app, name, c.me.id);
	return list ? readOk(list) : missedSong(app);
}
