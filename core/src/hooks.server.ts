// Every request passes here before its route. See docs/SERVER.md#requests-from-other-sites.
import { json, type Handle, type HandleServerError } from '@sveltejs/kit';
import { fromOurOrigin, isJsonBody } from '$lib/server/http/same-origin';
import { adminRefused, needsAdmin } from '$lib/server/host-gate';
import { getApp } from '$lib/server/app';
import { resolveCaller, type Caller } from '$lib/server/http/caller';
import { reportError } from '$lib/error-report';
import { FONT_PRELOAD_HEADER } from '$lib/design/fonts';
// Server-only, so the string never reaches a client bundle.
import errorPageCss from './error-page.css?inline';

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
	// Lazy, so a request that never asks who is calling (an asset, a static page) does not even start the app.
	let caller: Caller | undefined;
	Object.defineProperty(event.locals, 'caller', {
		get: () => (caller ??= resolveCaller(getApp(), event)),
		enumerable: true
	});
	// Every unsafe method on every path, matched route or not, so no spelling of a path skips it.
	if (!SAFE_METHODS.has(request.method)) {
		if (!fromOurOrigin(request, url)) return json({ error: 'request from another site refused' }, { status: 403 });
		if (!isJsonBody(request)) return json({ error: 'send application/json' }, { status: 415 });
	}
	const fixture = fixtures && (await fixtures.handleFixture(event));
	if (fixture) return fixture;
	// D-03's prefix rule, keyed on the MATCHED route id, never the raw path, which a client can percent-encode past a
	// prefix test. Each handler runs requireAdmin() too.
	if (needsAdmin(event.route.id, request.method) && !event.locals.caller.isAdmin) return adminRefused(event.cookies);
	const response = await resolve(event, { transformPageChunk: withErrorPageStyles });
	// The faces are `optional`, so a cold load must fetch them before the ~80 files Kit's own `Link` header names, or
	// they queue behind them on HTTP/1.1's six connections and miss the first paint.
	const html = response.headers.get('content-type')?.startsWith('text/html');
	if (html && /^\/\((client|moment)\)/.test(event.route.id ?? '')) {
		const kit = response.headers.get('link');
		response.headers.set('link', kit ? `${FONT_PRELOAD_HEADER}, ${kit}` : FONT_PRELOAD_HEADER);
	}
	return response;
};

/** S-02 (AR-28): an unexpected failure is logged under a request id, and the page is told only that id. */
export const handleError: HandleServerError = ({ error, event, status }) =>
	reportError(error, { route: event.route.id ?? event.url.pathname, status }, (line) =>
		console.error(`[core] ${line}`)
	);

/** The error page's styles in its own HTML, so it is styled on first paint and with JavaScript off (#1361): the root
 *  layout imports none, and a stylesheet the error page imported would load on every route. */
function withErrorPageStyles({ html }: { html: string }): string {
	// The attribute with its empty value: text such as a guest's name can spell it, but its quotes come out escaped.
	if (!html.includes('data-error-page=""')) return html;
	// A function, so a `$` in the CSS is never read as a replacement pattern.
	return html.replace('</head>', () => `<style>${errorPageCss}</style></head>`);
}
