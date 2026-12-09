/** The phone faces a new screen's first paint uses (DL-BLD-41). FontPreload.svelte links them, and hooks.server.ts
 *  names them in a phone page's `Link` header, which a cold load fetches ahead of the head's stylesheets. */
export const PRELOADED_FONTS = [
	'/fonts/asap-condensed-700.woff2',
	'/fonts/inter-400.woff2',
	'/fonts/inter-600.woff2'
] as const;

export const FONT_PRELOAD_HEADER = PRELOADED_FONTS.map(
	(href) => `<${href}>; rel=preload; as=font; type="font/woff2"; crossorigin`
).join(', ');
