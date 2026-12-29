<!-- ENC-NGSET-015 (settings.md §1 Wide): on the wide canvas Name and colour, Account (and its password sheet) and Help
  and about are Profile's rows, so each opens on the right of Profile's list. You and its other pages, and every page
  on the phone, are their own, as before. -->
<script lang="ts">
	import { page } from '$app/state';
	import { inCanvas } from '$lib/components/enc/canvas';
	import ProfilePage, { inProfile } from '$lib/client/you/ProfilePage.svelte';

	let { children } = $props();
	const canvas = inCanvas();
	const held = $derived(inProfile(page.url.pathname));
</script>

{#if canvas && held}
	<ProfilePage split opened={children} />
{:else}
	{@render children()}
{/if}
