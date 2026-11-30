// Thumbnail proxy with on-disk cache. Fetches a remote thumbnail once, stores it under the
// media cache dir, and serves subsequent hits from disk with long immutable cache headers.
// Pure cache-key + path logic is separated for unit testing.

import { derivedDir } from './paths';
import { createHash } from 'node:crypto';
import { readdir, rm, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';

// The thumb cache is DERIVED — regenerable, and therefore the first thing safe to evict.
const THUMB_DIR = () => join(derivedDir(), 'thumbs');

/** The cache's cap, in bytes: `ENCORE_THUMB_CACHE_MB` (default 200). Images of songs nobody picked fill it, so it
 *  is always bounded; a value that is not a positive number falls back to the default. */
export function thumbCacheCapBytes(env: Record<string, string | undefined> = process.env): number {
	const mb = Number(env.ENCORE_THUMB_CACHE_MB?.trim() || 200);
	return Math.round((Number.isFinite(mb) && mb > 0 ? mb : 200) * 1e6);
}

export interface CachedThumb {
	name: string;
	bytes: number;
	/** Last served: a hit touches the file (`serveThumb`), since many volumes never update atime. */
	usedAt: number;
}

/** PURE. The files to delete so the rest fit under `capBytes`: least recently served first. */
export function planThumbEviction(files: readonly CachedThumb[], capBytes: number): string[] {
	let total = files.reduce((n, f) => n + f.bytes, 0);
	const out: string[] = [];
	for (const f of [...files].sort((a, b) => a.usedAt - b.usedAt)) {
		if (total <= capBytes) break;
		out.push(f.name);
		total -= f.bytes;
	}
	return out;
}

const THUMB_NAME = /^[0-9a-f]{32}\.(?:jpg|jpeg|png|webp)$/;

/** Bring the cache under its cap. One listing of `thumbKey`-shaped names; a file that vanishes mid-sweep is
 *  skipped. Returns what it deleted. */
export async function sweepThumbCache(capBytes = thumbCacheCapBytes(), dir = THUMB_DIR()): Promise<string[]> {
	let names: string[];
	try {
		names = (await readdir(dir)).filter((n) => THUMB_NAME.test(n));
	} catch {
		return [];
	}
	const files: CachedThumb[] = [];
	for (const name of names) {
		try {
			const s = await stat(join(dir, name));
			if (s.isFile()) files.push({ name, bytes: s.size, usedAt: s.mtimeMs });
		} catch {
			// Gone between the listing and the stat.
		}
	}
	const doomed = planThumbEviction(files, capBytes);
	for (const name of doomed) await rm(join(dir, name), { force: true });
	return doomed;
}

// A full cache of 10k files takes ~75 ms to list and stat, so a burst of misses shares one sweep a minute (#1484).
const SWEEP_EVERY_MS = 60_000;
let lastSweepAt = -Infinity;
let lastSweep: Promise<string[]> | null = null;

function sweepThumbCacheSoon(): void {
	if (Date.now() - lastSweepAt < SWEEP_EVERY_MS) return;
	lastSweepAt = Date.now();
	lastSweep = sweepThumbCache().catch((err) => {
		console.warn('[thumbs] cache sweep failed:', err);
		return [];
	});
}

/** The most recent sweep a miss started, for tests. */
export function lastThumbSweep(): Promise<string[]> | null {
	return lastSweep;
}

// A hit refreshes the file's time at most once a day, so serving stays a read on a hot cache.
const TOUCH_AFTER_MS = 86_400_000;

// SSRF guard: only fetch hosts yt-dlp actually returns for thumbnails — without an allowlist,
// ?u=http://169.254.169.254/... turns this into a probe of the internal network / cloud metadata
// endpoint. See docs/ARCHITECTURE.md §10.
const ALLOWED_THUMB_HOSTS = new Set([
	'i.ytimg.com',
	'i9.ytimg.com',
	'img.youtube.com',
	'yt3.ggpht.com',
	'yt3.googleusercontent.com'
]);

/** Is this URL one we're willing to proxy? https-only + host allowlist. */
export function isAllowedThumbUrl(u: string): boolean {
	let parsed: URL;
	try {
		parsed = new URL(u);
	} catch {
		return false;
	}
	if (parsed.protocol !== 'https:') return false; // no http (SSRF to plaintext internal svcs)
	return ALLOWED_THUMB_HOSTS.has(parsed.hostname);
}

/** Stable, collision-resistant, filesystem-safe cache filename for a remote thumbnail URL. */
export function thumbKey(url: string): string {
	// SHA-256 hex: deterministic across restarts + collision-resistant, unlike the 64-bit seeded
	// Bun.hash, which could map two videos' thumbnails to the same cache file.
	const h = createHash('sha256').update(url).digest('hex').slice(0, 32);
	const ext = url.match(/\.(jpg|jpeg|png|webp)(\?|$)/i)?.[1]?.toLowerCase() ?? 'jpg';
	return `${h}.${ext}`;
}

export function thumbPath(url: string): string {
	return join(THUMB_DIR(), thumbKey(url));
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

const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export function contentTypeFor(key: string): string {
	const ext = key.split('.').pop() ?? 'jpg';
	return TYPES[ext] ?? 'image/jpeg';
}

const IMMUTABLE = 'public, max-age=2592000, immutable'; // 30 days
const FETCH_TIMEOUT_MS = 5000; // a hung upstream must not hold the request open

/** A 1×1 transparent GIF. */
const BLANK = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0));

/**
 * A cover we cannot serve, with its status kept: a transparent pixel and never cached. A browser draws an image body
 * whatever the status, so the row's own ▶ mark shows through instead of a broken-image glyph (#1465), with no client
 * code (an `onerror` would ship a runtime helper to every route). The next ask tries again.
 */
function blank(status: number): Response {
	return new Response(BLANK, { status, headers: { 'content-type': 'image/gif', 'cache-control': 'no-store' } });
}

/** Serve a thumbnail: from disk if cached, else fetch (allowlisted host) → cache → serve. */
export async function serveThumb(url: string): Promise<Response> {
	if (!isAllowedThumbUrl(url)) return blank(400);
	const path = thumbPath(url);
	const cached = Bun.file(path);
	if (await cached.exists()) {
		try {
			if (Date.now() - cached.lastModified > TOUCH_AFTER_MS) await utimes(path, new Date(), new Date());
		} catch {
			// A file that cannot be touched still serves; it is only evicted sooner.
		}
		return new Response(cached, {
			headers: { 'content-type': contentTypeFor(path), 'cache-control': IMMUTABLE, 'x-cache': 'HIT' }
		});
	}
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
		if (!res.ok) {
			// The upstream status (404, 429) is dropped by the blank answer, which <img> cannot report — name it in
			// the log so "why are thumbnails blank?" has an answer.
			console.warn(`[thumbs] upstream fetch for ${url} returned ${res.status}; serving 502`);
			return blank(502);
		}
		const bytes = await res.arrayBuffer();
		await Bun.write(path, bytes);
		// Each new image may take the cache past its cap (#1469); the sweep runs off the response.
		sweepThumbCacheSoon();
		return new Response(bytes, {
			headers: {
				'content-type': res.headers.get('content-type') ?? contentTypeFor(path),
				'cache-control': IMMUTABLE,
				'x-cache': 'MISS'
			}
		});
	} catch (err) {
		// AbortSignal.timeout firing is indistinguishable from a DNS/TLS failure once collapsed to
		// 'fetch failed' — bind and name it; still a 502.
		console.warn(`[thumbs] fetch for ${url} failed (timeout/network); serving 502:`, err);
		return blank(502);
	}
}
