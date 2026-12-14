// The CSRF and cross-site WebSocket guard, shared by hooks.server.ts (/api) and server.ts (/ws). See docs/SERVER.md#requests-from-other-sites.
// Relative imports only: server.ts loads this outside SvelteKit, where `$lib` does not resolve.

import { declaredOrigins, joinOrigin, resolveOrigin, type JoinSettings } from '../public-origin';

/** The host[:port] a browser named as the page that sent this request, or null when it named none. */
function senderHost(request: Request): string | null {
	const raw = request.headers.get('origin') ?? request.headers.get('referer');
	if (raw === null) return null;
	try {
		return new URL(raw).host;
	} catch {
		// The literal "null" a sandboxed iframe sends lands here: a browser that will not say who sent it is refused.
		return '';
	}
}

/**
 * Whether a browser could have sent this from a page of ours. Allowed: the request's own host (which allowed-host.ts
 * has already checked, so a rebinding name never gets here), the configured public
 * origin and the join address. No Origin and no Referer is a non-browser client (the worker, curl, a probe), which
 * carries no ambient cookie a third-party page could borrow, so it passes. `settings`: the app's, for the saved join
 * address.
 */
export function fromOurOrigin(request: Request, url: URL, settings: JoinSettings): boolean {
	const sender = senderHost(request);
	if (sender === null) return true;
	if (!sender) return false;
	// The declared addresses through public-origin.ts's one parse (#3906), so this list and the join code accept the
	// same spellings of ENCORE_PUBLIC_ORIGIN.
	const ours = [resolveOrigin(request, url, null), joinOrigin(request, url, settings), ...declaredOrigins(settings)];
	return ours.some((o) => new URL(o).host === sender);
}

/** A body a cross-site <form> cannot send: a form can only post urlencoded, multipart or text/plain. */
export function isJsonBody(request: Request): boolean {
	const type = request.headers.get('content-type');
	if (type === null) return request.headers.get('content-length') === '0' || !request.body;
	return type.split(';')[0]!.trim().toLowerCase() === 'application/json';
}
