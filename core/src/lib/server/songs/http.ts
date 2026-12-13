// What D-36's three handlers share: the joined caller from the session, `private, no-store` on every answer, the
// search cap, and a 500 that names no detail (withCaller, #3839).
import { json } from '@sveltejs/kit';
import type { EncoreApp } from '../app';
import { apiFail } from '../http/api';
import { perApp } from '../per-app';
import { withCaller, type CallerEvent } from '../http/with-caller';
import { roomCallerOf } from '../http/caller';
import { readFail, type Read } from '../reads/result';
import type { Caller } from './catalog';
import type { ErrorCode } from '../../contract';

/** D-36: more than this many searches in 10 s from one singer is `429 rate_limited`. */
const SEARCHES_PER_WINDOW = 20;
const WINDOW_MS = 10_000;
const searches = perApp('songs.searches', () => new Map<string, number[]>());

const NO_STORE = { 'cache-control': 'private, no-store' };

export const ok = <T>(data: T) => json({ ok: true, data }, { headers: NO_STORE });
export const fail = (status: number, code: ErrorCode, headers: Record<string, string> = {}) =>
	apiFail(status, code, status === 429 || status >= 500, { ...NO_STORE, ...headers });

/** How soon a phone asks again while boot is still putting songs back. */
const RESTORING_RETRY_S = 2;

/** A song read that missed (#3451): while boot's sidecar restore runs the song may only not be back yet, so the answer
 *  is a retryable `503 starting` with Retry-After; once it has ended, the song is really missing and it is `404`. */
export const missedSong = (app: EncoreApp): Read<never> =>
	app.restoringMedia() ? readFail(503, 'starting', true, RESTORING_RETRY_S) : readFail(404, 'not_found');

/** A song read's answer (#5577): `private, no-store`, and a refusal's Retry-After when it has one. */
export const songAnswer = <T>(r: Read<T>) =>
	r.ok ? ok(r.data) : fail(r.status, r.code, r.retryAfter === undefined ? {} : { 'Retry-After': String(r.retryAfter) });

export const missingSong = (app: EncoreApp) => songAnswer(missedSong(app));

/** Counts one search for this singer; false past 20 in 10 s. Each part has its own count: one query asks both, so a
 *  shared one let a normal typist's 11th key be refused (#5318). A part that only touches the room's own songs and one
 *  that asks the sources are limited apart. */
export function takeSearch(app: EncoreApp, singerId: string, part: 'library' | 'online'): boolean {
	const all = searches(app);
	const now = app.now();
	const key = `${part}:${singerId}`;
	const recent = (all.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
	if (recent.length >= SEARCHES_PER_WINDOW) return false;
	all.set(key, [...recent, now]);
	return true;
}

export function asCaller(
	event: CallerEvent,
	fn: (app: EncoreApp, caller: Caller) => Response | Promise<Response>
): Promise<Response> {
	const who = (_: EncoreApp, e: CallerEvent): Caller | null => {
		const c = roomCallerOf(e.locals.caller);
		return c ? { singerId: c.me.id, owner: c.owner } : null;
	};
	return withCaller(event, { tag: 'songs', who, headers: NO_STORE }, fn);
}
