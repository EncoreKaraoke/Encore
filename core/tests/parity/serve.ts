// Serves the pinned prototype copy (design/) for the parity project, on loopback only (QA-02).
import { realpathSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export const designRoot = resolve(import.meta.dir, 'design');

/** One static GET against `root`. Anything that resolves outside it is a 404, never a read. */
export function serveDesign(root: string, req: Request): Response {
	if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
	const url = new URL(req.url);
	let rel: string;
	try {
		rel = decodeURIComponent(url.pathname);
	} catch {
		return new Response(null, { status: 400 });
	}
	const path = resolve(root, '.' + rel);
	if (path !== root && !path.startsWith(root + sep)) return new Response(null, { status: 404 });
	const stat = statSync(path, { throwIfNoEntry: false });
	if (stat?.isDirectory()) {
		// Relative links in the prototypes (`phone/`, `../viewer.js`) need the trailing slash.
		if (!url.pathname.endsWith('/')) return Response.redirect(new URL(url.pathname + '/' + url.search, url).href, 301);
		return serveDesign(root, new Request(new URL('index.html' + url.search, url)));
	}
	// Real paths too, so a symlink in the copy can't point the server outside it.
	if (!stat?.isFile() || !realpathSync(path).startsWith(realpathSync(root) + sep))
		return new Response(null, { status: 404 });
	return new Response(Bun.file(path));
}

if (import.meta.main) {
	const port = Number(process.env.ENCORE_PARITY_PORT);
	if (!Number.isInteger(port) || port <= 0) throw new Error('ENCORE_PARITY_PORT must be set to a port');
	Bun.serve({ hostname: '127.0.0.1', port, fetch: (req) => serveDesign(designRoot, req) });
	console.log(`parity prototypes on http://127.0.0.1:${port}/`);
}
