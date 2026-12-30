// The lists service's API, v1 (#6104): JSON over HTTP for machines only, core first. Every request is checked in
// this order: a Host it answers to (the DNS-rebinding guard), no browser Origin, then the bearer token. See
// docs/arch/06-lists.md.
import { isIP } from 'node:net';
import type { Catalog } from './catalog';
import type { Lookups } from './lookups';
import { presents } from './token';
import { LIST_KINDS, type BrowseQuery, type ExternalTrack, type ListKind } from './types';

export interface ApiDeps {
	catalog: Catalog;
	lookups: Lookups;
	token: string;
	/** ENCORE_ALLOWED_HOSTS: more names it answers to, comma-separated, ports ignored. */
	allowedHosts?: string;
	version: string;
}

const LIMIT_MAX = 50;
const PROVIDER_ID = /^[a-z][a-z0-9-]{1,23}$/;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(body === undefined ? null : JSON.stringify(body), {
		status,
		headers: {
			...(body === undefined ? {} : { 'content-type': 'application/json; charset=utf-8' }),
			'x-content-type-options': 'nosniff',
			'cache-control': 'no-store',
			...headers
		}
	});
const fail = (status: number, code: string, headers?: Record<string, string>) =>
	json(status, { error: { code } }, headers);

/** The hostname of a Host header, lowercased and unbracketed, or null when it is not one. As core's guard reads it. */
function hostnameOf(host: string | null): string | null {
	if (!host || /[/?#@\s\\%,]/.test(host)) return null;
	try {
		const name = new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, '');
		return name.toLowerCase().replace(/\.$/, '') || null;
	} catch {
		return null;
	}
}

/** Any IP, `localhost`, the compose service's own name `lists`, or a name the operator listed. A rebinding page is
 *  always opened under its own hostname, so a name we never chose is refused. */
function hostAllowed(host: string | null, allowed: string | undefined): boolean {
	const name = hostnameOf(host);
	if (!name) return false;
	if (isIP(name) !== 0 || name === 'localhost' || name.endsWith('.localhost') || name === 'lists') return true;
	return (allowed ?? '').split(',').some((h) => hostnameOf(h.trim()) === name);
}

const isKind = (k: string): k is ListKind => (LIST_KINDS as readonly string[]).includes(k);

/** `?provider=&kind=&region=&tag=&limit=`, read as core's /api/lists reads it; null when any part is malformed. */
function browseQuery(p: URLSearchParams): (BrowseQuery & { provider?: string }) | null {
	const kind = p.get('kind');
	const limitRaw = p.get('limit');
	const limit = limitRaw === null ? 20 : Number(limitRaw);
	const region = p.get('region') ?? undefined;
	const tag = p.get('tag')?.trim() || undefined;
	const provider = p.get('provider') ?? undefined;
	if (
		(kind !== null && !isKind(kind)) ||
		!Number.isInteger(limit) ||
		limit < 1 ||
		limit > LIMIT_MAX ||
		(region !== undefined && !/^[A-Za-z]{2}$/.test(region)) ||
		(tag !== undefined && tag.length > 40) ||
		(provider !== undefined && !PROVIDER_ID.test(provider))
	)
		return null;
	return {
		...(kind ? { kind } : {}),
		...(region ? { region: region.toUpperCase() } : {}),
		...(tag ? { tag } : {}),
		...(provider ? { provider } : {}),
		limit
	};
}

/** `{"on":false}` is 12 bytes: anything near this is not a toggle. The server caps every body too (server.ts). */
export const PUT_BODY_MAX = 1024;

/** A JSON body of exactly `{ on: boolean }`, else null; `big` past PUT_BODY_MAX, declared or read. */
async function onBody(req: Request): Promise<boolean | null | 'big'> {
	if (Number(req.headers.get('content-length')) > PUT_BODY_MAX) return 'big';
	if (!/^application\/json(;|$)/i.test(req.headers.get('content-type') ?? '')) return null;
	try {
		const text = await req.text();
		if (text.length > PUT_BODY_MAX) return 'big';
		const b: unknown = JSON.parse(text);
		if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).join() !== 'on') return null;
		const on = (b as { on: unknown }).on;
		return typeof on === 'boolean' ? on : null;
	} catch {
		return null;
	}
}

/** The most tracks one ask matches; core asks a longer list in parts. */
export const MATCH_MAX = 100;
/** 100 tracks of the longest names allowed fit well inside this; the server caps every body at it too. */
export const MATCH_BODY_MAX = 64 * 1024;
const NAME_MAX = 300;

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/** One track to match: its names, and its length and ids when known. Null when any part is malformed. */
function trackOf(v: unknown): ExternalTrack | null {
	if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
	const { title, artist, durationSec, mbid, isrc } = v as Record<string, unknown>;
	if (!str(title, NAME_MAX) || !str(artist, NAME_MAX)) return null;
	if (durationSec !== undefined && !(typeof durationSec === 'number' && durationSec >= 0 && durationSec <= 86_400))
		return null;
	if ((mbid !== undefined && !str(mbid, 64)) || (isrc !== undefined && !str(isrc, 16))) return null;
	return {
		title,
		artist,
		...(durationSec ? { durationSec } : {}),
		...(mbid ? { mbid } : {}),
		...(isrc ? { isrc } : {}),
		sourceUrl: ''
	};
}

/** A JSON body of `{ tracks: [...] }`, 1 to MATCH_MAX of them, else null; `big` past MATCH_BODY_MAX. */
async function matchBody(req: Request): Promise<ExternalTrack[] | null | 'big'> {
	if (Number(req.headers.get('content-length')) > MATCH_BODY_MAX) return 'big';
	if (!/^application\/json(;|$)/i.test(req.headers.get('content-type') ?? '')) return null;
	try {
		const text = await req.text();
		if (text.length > MATCH_BODY_MAX) return 'big';
		const b: unknown = JSON.parse(text);
		if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).join() !== 'tracks') return null;
		const raw = (b as { tracks: unknown }).tracks;
		if (!Array.isArray(raw) || raw.length < 1 || raw.length > MATCH_MAX) return null;
		const tracks = raw.map(trackOf);
		return tracks.every((t) => t !== null) ? tracks : null;
	} catch {
		return null;
	}
}

export function api(deps: ApiDeps): (req: Request) => Promise<Response> {
	const { catalog, lookups } = deps;
	return async (req) => {
		if (!hostAllowed(req.headers.get('host'), deps.allowedHosts)) return fail(421, 'unknown_host');
		// A browser always sends Origin on a cross-origin call; nothing in a browser is a client of this service.
		if (req.headers.has('origin')) return fail(403, 'forbidden');
		if (!presents(req.headers, deps.token)) return fail(401, 'unauthorized', { 'www-authenticate': 'Bearer' });

		const url = new URL(req.url);
		const path = url.pathname;
		const method = req.method;
		const read = method === 'GET' || method === 'HEAD';

		if (path === '/v1/health') {
			if (!read) return fail(405, 'method_not_allowed', { allow: 'GET' });
			const providers = catalog.admin().map((p) => ({
				id: p.id,
				ok: p.health === undefined,
				...(p.health ? { lastError: p.health } : {})
			}));
			return json(200, { ok: true, version: deps.version, providers });
		}
		if (path === '/v1/providers') {
			if (!read) return fail(405, 'method_not_allowed', { allow: 'GET' });
			return json(200, catalog.admin());
		}
		if (path === '/v1/options') {
			if (!read) return fail(405, 'method_not_allowed', { allow: 'GET' });
			return json(200, catalog.options());
		}
		const provider = /^\/v1\/providers\/([^/]+)$/.exec(path);
		if (provider) {
			if (method !== 'PUT') return fail(405, 'method_not_allowed', { allow: 'PUT' });
			const on = await onBody(req);
			if (on === 'big') return fail(413, 'payload_too_large');
			if (on === null) return fail(400, 'bad_request');
			// An id is [a-z0-9-] only, so nothing in it needs decoding; anything else names no provider.
			return catalog.setOn(provider[1]!, on) ? json(204, undefined) : fail(404, 'not_found');
		}
		if (path === '/v1/lists') {
			if (!read) return fail(405, 'method_not_allowed', { allow: 'GET' });
			const q = browseQuery(url.searchParams);
			return q ? json(200, await catalog.browse(q)) : fail(400, 'bad_request');
		}
		if (path === '/v1/match') {
			if (method !== 'POST') return fail(405, 'method_not_allowed', { allow: 'POST' });
			const tracks = await matchBody(req);
			if (tracks === 'big') return fail(413, 'payload_too_large');
			if (tracks === null) return fail(400, 'bad_request');
			// A track with no kept answer is queued now and comes back `pending`: ask again for its answer.
			return json(200, { answers: tracks.map((t) => lookups.answer(t)) });
		}
		// One list, and with `/matched` each track's lookup answer too: a client with no library of its own needs one ask.
		const list = /^\/v1\/lists\/([^/]+?)(\/matched)?$/.exec(path);
		if (list) {
			if (!read) return fail(405, 'method_not_allowed', { allow: 'GET' });
			let id: string;
			try {
				id = decodeURIComponent(list[1]!);
			} catch {
				return fail(400, 'bad_request');
			}
			const got = await catalog.list(id);
			if (got === null) return fail(404, 'not_found');
			if (got === 'down') return fail(503, 'provider_down', { 'retry-after': '30' });
			if ('retryAfterSec' in got)
				return fail(429, 'rate_limited', { 'retry-after': String(Math.ceil(got.retryAfterSec)) });
			const tracks = got.tracks.map((t, position) => ({
				position,
				...t,
				...(list[2] ? lookups.answer(t) : {})
			}));
			return json(200, {
				list: got.list,
				tracks,
				...(list[2] ? { matching: tracks.some((t) => 'state' in t && t.state === 'pending') } : {}),
				...(got.stale ? { stale: true } : {})
			});
		}
		return fail(404, 'not_found');
	};
}
