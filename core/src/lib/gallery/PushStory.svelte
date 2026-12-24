<!-- ENC-NGF-003's story (/components/push, dev-only): a long list whose rows push a page, and the pushed page, so the
  push, Back, the kept scroll and the opener's focus can be filmed and tested before any screen pushes one. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { Button } from '$lib/components/ui/button';

	let { n }: { n?: string } = $props();
	const ROWS = Array.from({ length: 40 }, (_, i) => i + 1);
	// For the spec: hydrated, so a click is the router's (vite dev hydrates late; a click before it is a full load).
	let mounted = $state(false);
	onMount(() => (mounted = true));
</script>

{#if n === 'long'}
	<!-- #5894's 360 px check: a long title beside an action. -->
	<EncPushPage title="Bohemian Rhapsody (Live at Wembley Stadium, 13 July 1986)" parent="/components/push">
		{#snippet action()}<Button variant="secondary" size="tap">Add</Button>{/snippet}
		<p data-region="push-body">A pushed page with a long title.</p>
	</EncPushPage>
{:else if n}
	<EncPushPage title={`Song ${n}`} parent="/components/push">
		<p data-region="push-body">A pushed page, number {n}.</p>
	</EncPushPage>
{:else}
	<main class="under" data-region="push-under" data-hydrated={mounted || undefined}>
		<h1 tabindex="-1">Songs</h1>
		<ul>
			{#each ROWS as i (i)}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the story's dev-only route, not in the route types -->
				<li><a data-push href={`/components/push/${i}`}>Song {i}</a></li>
			{/each}
		</ul>
	</main>
{/if}

<style>
	.under {
		padding: var(--enc-space-base);
	}
	ul {
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	a {
		display: block;
		min-height: var(--enc-size-tap);
		color: var(--enc-color-text-primary);
	}
</style>
