// Every request passes here before its route. See docs/SERVER.md#requests-from-other-sites.
import { json, type Handle } from '@sveltejs/kit';
import { fromOurOrigin, isJsonBody } from '$lib/server/http/same-origin';
import { adminRefused, isHost, needsAdmin } from '$lib/server/host-gate';
// Server-only, so the string never reaches a client bundle.
import errorPageCss from './error-page.css?inline';

/** Keyed on the MATCHED route, never the raw path, which a client can percent-encode past a prefix test. The route
 *  checks the host too; this is the second layer. `/api/metrics` is not here: any phone reads it, and the route
 *  itself withholds the host's details and the CSV (#1586). */
const HOST_ONLY_ROUTES = new Set(['/api/library/sizes', '/api/library/same-song']);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Dev fixtures (D-32): `__ENCORE_FIXTURES__` is a build-time constant, so a build without ENCORE_FIXTURES=1 drops
// this import and the module never ships. Unit tests run without Vite, where it is undeclared and so off.
declare const __ENCORE_FIXTURES__: boolean | undefined;
const fixtures =
	typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__
		? await import('$lib/server/dev/fixture-route')
		: null;

export const handle: Handle = async ({ event, resolve }) => {
	const { request, url } = event;
	// Every unsafe method on every path, matched route or not, so no spelling of a path skips it.
	if (!SAFE_METHODS.has(request.method)) {
		if (!fromOurOrigin(request, url)) return json({ error: 'request from another site refused' }, { status: 403 });
		if (!isJsonBody(request)) return json({ error: 'send application/json' }, { status: 415 });
	}
	const fixture = fixtures && (await fixtures.handleFixture(event));
	if (fixture) return fixture;
	if (event.route.id && HOST_ONLY_ROUTES.has(event.route.id) && !isHost(event.cookies)) {
		return json({ error: 'only the host can open this' }, { status: 403 });
	}
	// D-03's prefix rule, on the matched route id like the set above; each handler runs requireAdmin() too.
	if (needsAdmin(event.route.id, request.method) && !isHost(event.cookies)) return adminRefused(event.cookies);
	return resolve(event, { transformPageChunk: withErrorPageStyles });
};

/** The error page's styles in its own HTML, so it is styled on first paint and with JavaScript off (#1361): the root
 *  layout imports none, and a stylesheet the error page imported would load on every route. */
function withErrorPageStyles({ html }: { html: string }): string {
	// The whole rendered tag, not the bare word: text such as a guest's name can spell the word, never a raw `<div`.
	if (!html.includes('<div class="app-shell" data-error-page=""')) return html;
	// A function, so a `$` in the CSS is never read as a replacement pattern.
	return html.replace('</head>', () => `<style>${errorPageCss}</style></head>`);
}
