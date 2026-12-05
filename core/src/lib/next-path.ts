/**
 * Resolve a caller-supplied `?next=` to a destination inside this app — an open-redirect guard, because a join link
 * is the one URL handed to strangers at a party. `goto()` accepts `//evil.example` and `https://evil.example`; `/\`
 * normalizes to `//` in some parsers; and a percent-encoded tab/LF/CR survives a naive prefix denylist, because the
 * WHATWG URL parser strips ASCII tab/LF/CR BEFORE parsing. So we ALLOWLIST: resolve the target against a synthetic
 * origin and keep it only if it stays there. The path it keeps must also read as a path, not a host: dot segments can
 * resolve to one that starts with two slashes, and a router may decode an escaped one, so a resolved path that starts
 * with `//` or `/\`, raw or decoded, or that doesn't decode, falls back too.
 */
export function safeNextPath(next: string | null | undefined, fallback = '/'): string {
	if (!next) return fallback;
	if (!next.startsWith('/')) return fallback;
	let resolved: URL;
	try {
		resolved = new URL(next, `http://x.invalid`);
	} catch {
		return fallback;
	}
	if (resolved.origin !== `http://x.invalid`) return fallback;
	const decoded = decodedPath(resolved.pathname);
	if (decoded === null || HOSTLIKE.test(resolved.pathname) || HOSTLIKE.test(decoded)) return fallback;
	return resolved.pathname + resolved.search + resolved.hash;
}

const HOSTLIKE = /^\/[/\\]/;

/** A path as a router reads it, decoded; null when it doesn't decode. Area checks run on this, not the raw path. */
export function decodedPath(pathname: string): string | null {
	try {
		return decodeURIComponent(pathname);
	} catch {
		return null;
	}
}
