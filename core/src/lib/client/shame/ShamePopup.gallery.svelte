<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'ShamePopup', title: 'Banned-song popup', surfaces: ['app'] };
</script>

<script lang="ts">
	// G-06 §12 (D-49): the popup from a search field (Pick something else clears it) and from an Add (focus returns to
	// it), built in and custom. The custom pool is this section's own, so the rotation shows without a session.
	import { t } from '$lib/copy';
	import { DEFAULT_SHAME_PHRASES } from '$lib/party/phone-view';
	import { Button } from '$lib/components/ui/button';
	import ShamePopup from './ShamePopup.svelte';
	import { ShamePopup as Popup } from './shame.svelte';

	const popup = new Popup({
		fetchPool: async () => [...DEFAULT_SHAME_PHRASES],
		storage: () => sessionStorage,
		random: Math.random,
		focused: () => document.activeElement as HTMLElement | null
	});
	// The pool fetch fails, so the custom popup leads with its fallback headline.
	const noPool = new Popup({
		fetchPool: async () => Promise.reject(new Error('offline')),
		storage: () => sessionStorage,
		random: Math.random,
		focused: () => document.activeElement as HTMLElement | null
	});
	let q = $state('sweet caroline');
	let field = $state<HTMLInputElement | null>(null);
	// Demo text: the songs and buttons only open the popup; the popup's own copy is the real one.
	const DEMO = {
		settle: 'Settle',
		addBuiltin: 'Add Sweet Caroline',
		addCustom: 'Add Wonderwall',
		addFallback: 'Add Wonderwall, no phrase pool',
		addUntitled: 'Add a song with no title'
	};
	const pickFromSearch = () => {
		q = '';
		field?.focus();
	};
</script>

<div class="demos">
	<input bind:this={field} bind:value={q} aria-label={t.search.placeholder} data-demo="search" />
	<Button
		data-demo="settle"
		onclick={() => void popup.show({ shame: 'builtin', title: 'Sweet Caroline', onPick: pickFromSearch })}
		>{DEMO.settle}</Button
	>
	<Button
		data-demo="add-builtin"
		variant="add"
		onclick={() => void popup.show({ shame: 'builtin', title: 'Sweet Caroline' })}>{DEMO.addBuiltin}</Button
	>
	<Button data-demo="add-custom" variant="add" onclick={() => void popup.show({ shame: 'custom', title: 'Wonderwall' })}
		>{DEMO.addCustom}</Button
	>
	<Button
		data-demo="add-fallback"
		variant="add"
		onclick={() => void noPool.show({ shame: 'custom', title: 'Wonderwall' })}>{DEMO.addFallback}</Button
	>
	<Button data-demo="add-untitled" variant="add" onclick={() => void popup.show({ shame: 'builtin', title: '' })}
		>{DEMO.addUntitled}</Button
	>
</div>
{#if popup.open}<ShamePopup popup={popup} />{/if}
{#if noPool.open}<ShamePopup popup={noPool} />{/if}

<style>
	.demos {
		display: grid;
		gap: var(--enc-space-md);
	}
	/* A stand-in for G-06's field, sized as one. */
	input {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: var(--enc-size-tap);
		padding-inline: var(--enc-space-base);
		font: inherit;
	}
</style>
