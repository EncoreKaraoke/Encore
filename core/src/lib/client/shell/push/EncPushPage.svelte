<!-- ENC-NGF-003 (next-gen shell.md, Pushed pages): a page pushed over a tab, the tab bar and mini-player still there.
  Back top-left, then the title (or a screen's own header, a song's, which carries its own heading), then an optional
  action top-right. Opened from a `data-push` link, it slides in (push.ts). Back is the entry before when it is the
  app's own, else `parent` in this entry's place, never out of the app (back.ts). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { t } from '$lib/copy';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { Button } from '$lib/components/ui/button';
	import Back from '$lib/components/enc/icons/Back.svelte';

	let {
		title,
		parent,
		header,
		action,
		children
	}: { title: string; parent: string; header?: Snippet; action?: Snippet; children: Snippet } = $props();

	function back() {
		if (hasAppEntryBefore()) history.back();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `parent` is a resolved path the screen passes
		else void goto(parent, { replaceState: true });
	}
</script>

<main class="push" data-region="push-page">
	<div class="top" data-region="push-head">
		<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button>
		{#if header}{@render header()}{:else}<h1 tabindex="-1">{title}</h1>{/if}
		{#if action}<span class="action">{@render action()}</span>{/if}
	</div>
	{@render children()}
</main>

<style>
	.push {
		display: grid;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	.top {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: anywhere;
	}
	.action {
		grid-column: 3;
	}
</style>
