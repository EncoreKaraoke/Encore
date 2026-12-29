<!-- G-18 AT-04: a cold load of `/now` or `/line` opens the drawer at that part on this same entry; its close replaces
  the page with home, so Back gets no extra entry (`closeOverlay`). The layout renders the drawer; the route draws
  Discover under it (#2838). After the first navigation: shallow state cannot be written before the router runs. And
  after the socket's first snapshot, or once the socket gives up: opened before it, the drawer drew a song card for an
  empty room and a line with no rows, then reflowed both as the room came in (p22). -->
<script lang="ts" module>
	/** The URL the router last finished on. Crossing 64em remounts the page, and this with it, with no navigation to
	 *  wait for: on the URL the router already ran for, it may open at once (before the room came in, it never did). */
	let routedAt = '';
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { party } from '$lib/party/store.svelte';
	import {
		openDrawerCold,
		openNowInPlaceCold,
		openRoomSheet,
		openRowSheetCold,
		openSheetCold
	} from '$lib/client/shell/history.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import type { DrawerPart } from './snaps';

	/** `page`: `/now` is the Now page here (ENC-NGNOW-001), so there is no drawer to open; only `?room=1`'s sheet. */
	let { at, page: onPage = false }: { at: DrawerPart; page?: boolean } = $props();

	let navigated = $state(routedAt === page.url.href);
	afterNavigate(() => {
		routedAt = page.url.href;
		navigated = true;
	});
	// `online` is the socket open, before its snapshot; any other state but `connecting` is it giving up for now.
	const roomKnown = $derived(party.room !== null || !['connecting', 'online'].includes(party.connection));
	$effect(() => {
		if (!navigated || !roomKnown) return;
		navigated = false;
		untrack(open);
	});

	function open(): void {
		if (page.state.drawer) return;
		// G-20: `/line?view=mine` opens The line at Mine.
		if (at === 'line' && page.url.searchParams.get('view') === 'mine') layout.lineView = 'mine';
		// H-07: `/line?row=<turnId>` is that row's sheet over The line.
		const row = at === 'line' ? page.url.searchParams.get('row') : null;
		if (row) return openRowSheetCold(row);
		const room = page.url.searchParams.get('room') === '1';
		// H-05: wide, `/now?room=1` is the Room sheet alone over the page, the panel closed (#3522); on Now, over Now.
		if (room && (layout.canvas || onPage)) return openSheetCold('room');
		if (onPage) return;
		// ENC-NGW-003 (#6040): on the canvas the song card is Now in place, not the side panel.
		if (at === 'song' && layout.canvas && !room) return openNowInPlaceCold();
		openDrawerCold(at);
		// H-05: `/now?room=1` is the Room sheet over the drawer.
		if (room) openRoomSheet();
	}
</script>
