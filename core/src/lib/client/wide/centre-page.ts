// ENC-NGW-002 (wide.md §1, §4 Centre pages; AT-W-04): on the canvas, the pages r6 draws with the top band are these;
// every other page the phone pushes is a centre page: the page's own Back and title lead the centre column, the top
// band gives way, and the Line and the band stay. Route ids as SvelteKit names them, their groups dropped.
const WITH_TOP_BAND = new Set([
	'/',
	'/search',
	'/surprise',
	'/line',
	'/now',
	'/now/deck',
	'/you',
	'/room',
	'/crates/[crateId]',
	'/song/[mediaId]',
	// ENC-NGSR-003: the phone's pushed Song page; on the canvas this URL is Search with the song's sheet.
	'/search/song/[mediaId]'
]);

/** True when the route (`page.route.id`) is a centre page on the canvas. An unmatched route keeps the top band. */
export function isCentrePage(routeId: string | null): boolean {
	if (!routeId) return false;
	return !WITH_TOP_BAND.has(routeId.replace(/\/\([^)]+\)/g, '') || '/');
}
