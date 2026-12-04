<!-- What both phone route groups put around a new screen (01 §3, AR-09, DS-13): the Encore component set, the phone
  faces (each layout imports phone.css itself, the surface rule), the page's one PartyClient, the S-01 connection banner's slot, and in (client) the Toaster. The
  night's phase rides on the root, so the tokens follow it. -->
<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import type { PartyClient } from '$lib/party/client';
	import { useEncUi } from '$lib/design/ui';
	import FontPreload from '$lib/design/FontPreload.svelte';
	import EncToaster from '$lib/components/enc/toast/EncToaster.svelte';
	import ConnectionBanner from '$lib/client/state/ConnectionBanner.svelte';
	import { useConnectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { party } from '$lib/party/store.svelte';
	import { connectParty } from './session';
	import { useBuzz } from '$lib/client/turn/buzz.svelte';

	let { toaster = false, children }: { toaster?: boolean; children: Snippet } = $props();

	useEncUi();
	// The buzz lives outside the page, so it fires wherever you are (01 §6.3, OD-10).
	useBuzz();
	// Not closed on unmount: the other group's layout takes the same client over (AR-09).
	let client = $state<PartyClient | null>(null);
	onMount(() => {
		client = connectParty();
	});
	const banner = useConnectionBanner(() => party.connection !== 'online');
	const inLine = $derived(party.lineOrder.some((id) => party.turns.get(id)?.mine));
</script>

<FontPreload />

<div data-ui="enc" data-phase={party.room?.phase ?? 'peak'} class="enc-root">
	<div data-region="banner">
		<ConnectionBanner
			connection={party.connection}
			showFor={banner.showFor}
			inLine={inLine}
			onretry={() => client?.reconnectNow()}
		/>
	</div>
	{@render children()}
	{#if toaster}<EncToaster />{/if}
</div>

<style>
	.enc-root {
		min-height: 100dvh;
		background: var(--enc-color-bg);
		color: var(--enc-color-text-primary);
	}
</style>
