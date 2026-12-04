<!-- What both phone route groups put around a new screen (01 §3, AR-09, DS-13): the Encore component set, the phone
  faces (each layout imports phone.css itself, the surface rule), the page's one PartyClient, the S-01 connection banner's slot, and in (client) the Toaster. The
  night's phase rides on <html> (AR-40), so the tokens follow it and phase.css fades them. -->
<script lang="ts">
	import { onMount, untrack, type Snippet } from 'svelte';
	import type { Phase } from '$lib/contract/state';
	import { nextShownPhase } from './phase';
	import type { PartyClient } from '$lib/party/client';
	import { useEncUi } from '$lib/design/ui';
	import FontPreload from '$lib/design/FontPreload.svelte';
	import EncToaster from '$lib/components/enc/toast/EncToaster.svelte';
	import ConnectionBanner from '$lib/client/state/ConnectionBanner.svelte';
	import { useConnectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { party } from '$lib/party/store.svelte';
	import { connectParty } from './session';
	import { useBuzz } from '$lib/client/turn/buzz.svelte';
	import { useSheetHost } from './history.svelte';

	let { toaster = false, children }: { toaster?: boolean; children: Snippet } = $props();

	useEncUi();
	// AR-34: Back closes an open confirm or event sheet in place, on every screen of both groups.
	useSheetHost();
	// The buzz lives outside the page, so it fires wherever you are (01 §6.3, OD-10).
	useBuzz();
	// Not closed on unmount: the other group's layout takes the same client over (AR-09).
	let client = $state<PartyClient | null>(null);
	onMount(() => {
		client = connectParty();
	});
	const banner = useConnectionBanner(() => party.connection !== 'online');
	const inLine = $derived(party.lineOrder.some((id) => party.turns.get(id)?.mine));

	// AR-40: the room's phase, held on the singer's own phone until the song ends. Left on <html> when the shell
	// unmounts: the other group's shell takes it over, and the old screens read no --enc-phase-* token.
	const singing = $derived(
		!!party.me && !!party.now && [party.now.singer.singerId, party.now.partner?.singerId].includes(party.me.singerId)
	);
	let shown = $state<Phase | null>(null);
	$effect(() => {
		const next = nextShownPhase(
			untrack(() => shown),
			party.room?.phase ?? 'peak',
			singing
		);
		untrack(() => {
			shown = next;
			document.documentElement.dataset.phase = next;
		});
	});
</script>

<FontPreload />

<div data-ui="enc" class="enc-root">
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
	/* The phase's room glow over its solid ground, as the prototype's `.screen`; phase.css fades both. */
	.enc-root {
		min-height: 100dvh;
		background:
			radial-gradient(ellipse 90% 45% at 80% -8%, var(--enc-phase-room-glow) 0, transparent 70%), var(--enc-phase-bg);
		color: var(--enc-color-text-primary);
	}
</style>
