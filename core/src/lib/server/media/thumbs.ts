// Song covers, served by the box (#5484): phones never reach the image hosts, so the Privacy line stays true. The
// box fetches a song's stored `thumbnail` once, from an allowlisted host, and keeps it under `derived/thumbs/`,
// which retention counts and a song's delete removes.

import { derivedDir } from './paths';
import { createHash, randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

// The thumb cache is DERIVED — regenerable, and therefore the first thing safe to evict.
export const THUMB_DIR = () => join(derivedDir(), 'thumbs');

/** Stable, collision-resistant, filesystem-safe cache filename for a remote thumbnail URL. */
export function thumbKey(url: string): string {
	// SHA-256 hex: deterministic across restarts + collision-resistant, unlike the 64-bit seeded
	// Bun.hash, which could map two videos' thumbnails to the same cache file.
	const h = createHash('sha256').update(url).digest('hex').slice(0, 32);
	const ext = url.match(/\.(jpg|jpeg|png|webp)(\?|$)/i)?.[1]?.toLowerCase() ?? 'jpg';
	return `${h}.${ext}`;
}

/** The cached image as a media ref, so retention can count and evict it and a delete removes it (XR-MED-03). */
export function thumbRef(url: string): string {
	return `derived/thumbs/${thumbKey(url)}`;
}

const THUMB_REF = /^derived\/thumbs\/([0-9a-f]{32}\.(?:jpg|jpeg|png|webp))$/;
/** A `thumbRef`'s file on disk, else null. The public media route refuses this folder (`safeMediaPath`), so
 *  retention resolves its own refs here, by the key's exact shape. */
export function thumbFileOf(ref: string): string | null {
	const name = THUMB_REF.exec(ref)?.[1];
	return name ? join(THUMB_DIR(), name) : null;
}

/** The hosts the sources return covers on: YouTube's stills, YouTube Music's covers, Spotify's album art. */
const COVER_HOSTS = new Set([
	'i.ytimg.com',
	'i9.ytimg.com',
	'img.youtube.com',
	'yt3.ggpht.com',
	'yt3.googleusercontent.com',
	'lh3.googleusercontent.com',
	'i.scdn.co'
]);

/** https on the default port, to an allowlisted host: the only covers the box fetches. */
export function isCoverUrl(u: string): boolean {
	let p: URL;
	try {
		p = new URL(u);
	} catch {
		return false;
	}
	// URL drops an explicit :443, so any port left is a non-default one.
	return p.protocol === 'https:' && p.port === '' && !p.username && !p.password && COVER_HOSTS.has(p.hostname);
}

/** A cover is tens of KB; past this the upstream is not sending a cover. */
export const MAX_COVER_BYTES = 2_000_000;
const FETCH_TIMEOUT_MS = 5_000;
const MAX_REDIRECTS = 3;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const TYPE_OF: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
// The path names the cover's key, so a new cover is a new path and the old one may be kept.
const CACHE = { 'cache-control': 'private, max-age=2592000, immutable', 'x-content-type-options': 'nosniff' };

const image = (body: Blob | Uint8Array<ArrayBuffer>, key: string, hit: boolean) =>
	new Response(body, {
		headers: {
			...CACHE,
			'content-type': TYPE_OF[key.split('.').pop()!] ?? 'image/jpeg',
			'x-cache': hit ? 'HIT' : 'MISS'
		}
	});
const refused = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

/** fetch, following a redirect only to another allowlisted URL; null when a hop is refused or there are too many. */
async function fetchAllowed(url: string, signal: AbortSignal): Promise<Response | null> {
	let next = url;
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		const res = await fetch(next, { signal, redirect: 'manual' });
		if (res.status < 300 || res.status >= 400) return res;
		const location = res.headers.get('location');
		await res.body?.cancel();
		if (!location) return null;
		next = new URL(location, next).href;
		if (!isCoverUrl(next)) return null;
	}
	return null;
}

/** The body, or null once it passes `cap` bytes (the stream is cancelled there). */
async function readCapped(res: Response, cap: number): Promise<Uint8Array<ArrayBuffer> | null> {
	if (Number(res.headers.get('content-length') ?? 0) > cap || !res.body) {
		await res.body?.cancel();
		return null;
	}
	const reader = res.body.getReader();
	const parts: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > cap) {
			await reader.cancel();
			return null;
		}
		parts.push(value);
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.byteLength;
	}
	return out;
}

/** A song's cover from the cache, else fetched once and cached. 400 for a URL off the allowlist, 502 for an upstream
 *  that fails, times out, redirects off the allowlist, sends no image or too much. The timeout covers the body too.
 *  shortcut: the cache has no cap of its own; retention evicts it with the songs, add a cap if online hits pile up. */
export async function serveCover(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
	if (!isCoverUrl(url)) return refused(400);
	const key = thumbKey(url);
	const path = join(THUMB_DIR(), key);
	const cached = Bun.file(path);
	if (await cached.exists()) return image(cached, key, true);
	try {
		const res = await fetchAllowed(url, AbortSignal.timeout(timeoutMs));
		const type = res?.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
		if (!res?.ok || !IMAGE_TYPES.has(type)) {
			await res?.body?.cancel();
			console.warn(`[thumbs] cover fetch answered ${res ? `${res.status} ${type}` : 'a refused redirect'}`);
			return refused(502);
		}
		const bytes = await readCapped(res, MAX_COVER_BYTES);
		if (!bytes) return refused(502);
		// Written aside and renamed, so a cover read at the same time is never half a file.
		const part = `${path}.${randomUUID()}.part`;
		try {
			await Bun.write(part, bytes);
			await rename(part, path);
		} catch (err) {
			await rm(part, { force: true });
			console.warn('[thumbs] cover not cached:', err);
		}
		return image(bytes, key, false);
	} catch (err) {
		console.warn('[thumbs] cover fetch failed:', err instanceof Error ? err.name : err);
		return refused(502);
	}
}
