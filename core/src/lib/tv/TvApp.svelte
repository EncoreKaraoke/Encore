<!-- ENC-TVF-001: the new TV's root (TV-41, TV-46, TV-47). It paints the server load's TvSnapshot at once, then opens
  the page's one socket (PartyClient, `role=tv`) at `location.origin`, whose snapshot and coalesced deltas keep that
  snapshot current. The scene is on the root for the screens and their tests.
  shortcut: the T- screens render inside as their tasks land; until then the root carries the scene and the code. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { party } from '$lib/party/store.svelte';
	import { openParty, type PartySocket } from '$lib/party/client';
	import { createCoalescer } from '$lib/party/coalesce';
	import { tvScreenId } from './screen-id';
	import { tvEnv, type TvShell } from './env';
	import { TvStore, type TvFirstPaint } from './tv-store.svelte';

	let { first }: { first: TvFirstPaint | null } = $props();

	// The page's first paint is the server's; from here only the socket writes the store.
	// svelte-ignore state_referenced_locally
	const store = new TvStore(first);
	const tv = $derived(store.tv);
	let shell = $state<TvShell | undefined>(undefined);

	onMount(() => {
		shell = tvEnv().shell;
		const client = openParty({
			role: 'tv',
			store: party,
			tv: store,
			// TV-46: this page's own origin, never a configured one.
			connect: (path) => new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`) as unknown as PartySocket,
			coalesce: (apply) => createCoalescer(250, apply),
			screenId: (fresh) => tvScreenId(undefined, fresh)
		});
		return () => client.close();
	});
</script>

{#if tv}
	<main data-ui="enc-tv" data-scene={tv.scene} data-shell={shell} data-connection={party.connection}>
		<p data-tv-code>{tv.room.code}</p>
	</main>
{/if}
