<!-- G-18 AT-04: a cold load of `/now` or `/line` opens the drawer at that part on this same entry; its close replaces
  the page with home, so Back gets no extra entry (`closeOverlay`). The layout renders the drawer; the route draws
  Discover under it (#2838). After the first navigation: shallow state cannot be written before the router runs. And
  after the socket's first snapshot, or once the socket gives up: opened before it, the drawer drew a song card for an
  empty room and a line with no rows, then reflowed both as the room came in (p22). A socket that stays silent is
  waited on for WAIT_MS at most, so the page never shows Discover alone for long; the drawer then opens on its
  skeleton (S-04). -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { party } from '$lib/party/store.svelte';
	import { openDrawerCold, openRoomSheet, openRowSheetCold } from '$lib/client/shell/history.svelte';
	import { layout } from '$lib/client/layout.svelte';

	let { at }: { at: 'song' | 'line' } = $props();

	const WAIT_MS = 2_000;
	let navigated = $state(false);
	let waited = $state(false);
	afterNavigate(() => (navigated = true));
	$effect(() => {
		if (!navigated) return;
		const timer = setTimeout(() => (waited = true), WAIT_MS);
		return () => clearTimeout(timer);
	});
	// `online` is the socket open, before its snapshot; any other state but `connecting` is it giving up for now.
	const roomKnown = $derived(party.room !== null || !['connecting', 'online'].includes(party.connection));
	$effect(() => {
		if (!navigated || !(roomKnown || waited)) return;
		navigated = false;
		waited = false;
		untrack(open);
	});

	function open(): void {
		if (page.state.drawer) return;
		// G-20: `/line?view=mine` opens The line at Mine.
		if (at === 'line' && page.url.searchParams.get('view') === 'mine') layout.lineView = 'mine';
		// H-07: `/line?row=<turnId>` is that row's sheet over The line.
		const row = at === 'line' ? page.url.searchParams.get('row') : null;
		if (row) return openRowSheetCold(row);
		openDrawerCold(at);
		// H-05: `/now?room=1` is the Room sheet over the drawer.
		if (page.url.searchParams.get('room') === '1') openRoomSheet();
	}
</script>
