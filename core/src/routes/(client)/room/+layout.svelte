<!-- ENC-NGSET-014 (settings.md §1 Wide, NG-072): on the wide canvas Room settings is the list and each of its pages
  opens on its right (SettingsSplit; one pane at a time under 64em). On the phone each page is its own, as before. -->
<script lang="ts">
	import { page } from '$app/state';
	import { inCanvas } from '$lib/components/enc/canvas';
	import RoomSettings from '$lib/client/room/RoomSettings.svelte';

	let { children } = $props();
	const canvas = inCanvas();
	const atList = $derived(page.url.pathname === '/room');
	// The top band's Room (/room/here, ENC-NGW-009) is the room itself, not a settings page: it keeps its own column.
	const ownPage = $derived(/^\/room\/here(\/|$)/.test(page.url.pathname));
</script>

{#if canvas && !ownPage}
	<RoomSettings split opened={atList ? null : children} />
{:else}
	{@render children()}
{/if}
