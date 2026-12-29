<!-- ENC-NGSET-015 (settings.md §1 Wide, AT-SET-34): on the wide canvas Profile is the list and Home shelves (and a
  shelf's options) open on its right (SettingsSplit; one pane at a time under 64em). On the phone each page is its
  own, as before. -->
<script lang="ts">
	import { page } from '$app/state';
	import { inCanvas } from '$lib/components/enc/canvas';
	import ProfilePage from '$lib/client/you/ProfilePage.svelte';

	let { children } = $props();
	const canvas = inCanvas();
	const atList = $derived(page.url.pathname === '/profile');
</script>

{#if canvas}
	<ProfilePage split opened={atList ? null : children} />
{:else}
	{@render children()}
{/if}
