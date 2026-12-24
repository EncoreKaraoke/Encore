<!-- #6090 (NGW-006/010): the canvas has no tabs, so You and Playlists, places on the phone, open as centre pages with
  Back to Discover (wide.md "Centre pages"). The phone keeps its tabs and draws nothing here. Back (AR-42): the entry
  before when it is Discover, else Discover in this one's place. -->
<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { layout } from '$lib/client/layout.svelte';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { Button } from '$lib/components/ui/button';
	import Back from '$lib/components/enc/icons/Back.svelte';

	let fromDiscover = false;
	afterNavigate((nav) => void (fromDiscover = nav.from?.route.id === '/(client)'));
	function back(): void {
		if (fromDiscover && hasAppEntryBefore()) history.back();
		else void goto(resolve('/'), { replaceState: true });
	}
</script>

{#if layout.canvas}
	<Button variant="secondary" size="icon" aria-label={t.nav.back} data-region="discover-back" onclick={back}
		><Back aria-hidden="true" /></Button
	>
{/if}
