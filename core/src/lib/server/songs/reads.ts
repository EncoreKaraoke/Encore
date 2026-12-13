// D-36's Surprise me read (#5577), for `/api/room/surprise` and G-05 Discover's load (whether the button shows).
import type { Song } from '$lib/contract';
import { getApp } from '../app';
import { roomCallerOf } from '../http/caller';
import { localFixtureCaller } from '../loopback';
import { fixtureFirst } from '../reads/fixture-first';
import { readFail, readOk, type Read, type ReadEvent } from '../reads/result';
import { surprise } from './catalog';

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
