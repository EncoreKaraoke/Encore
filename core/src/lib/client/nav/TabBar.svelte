<!-- C1 TabBar (02 C1, G-19, C-NOW-05): the phone/tablet's three places, icon over label, under the pill. `current`
  comes from the base page (01 §2.1, `currentPlace`), never from an open sheet's URL. A tap closes a sheet or the
  drawer as it goes (`goToPlace`), and focus lands on the new page's heading. -->
<script lang="ts" module>
	import type { Place } from './place';

	export interface TabBarProps {
		current: Place | null;
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import { goToPlace } from '$lib/client/shell/history.svelte';
	import { focusPageHeading } from '$lib/client/shell/focus';

	let { current }: TabBarProps = $props();

	const tabs = [
		{ id: 'discover', href: resolve('/'), label: t.nav.discover, Icon: Browse },
		{ id: 'playlists', href: resolve('/playlists'), label: t.nav.playlists, Icon: Heart },
		{ id: 'you', href: resolve('/you'), label: t.nav.you, Icon: User }
	] as const;

	async function go(e: MouseEvent, href: string) {
		// A new tab or window is the browser's: only a plain click is ours.
		if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		if (!(await goToPlace(href))) return;
		await tick();
		focusPageHeading();
	}
</script>

<nav class="tabbar" aria-label={t.nav.label} data-region="nav" data-nodrag>
	{#each tabs as tab (tab.id)}
		<a href={tab.href} aria-current={current === tab.id ? 'page' : undefined} onclick={(e) => go(e, tab.href)}>
			<tab.Icon aria-hidden="true" />
			<span>{tab.label}</span>
		</a>
	{/each}
</nav>

<style>
	.tabbar {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		padding: var(--enc-space-3xs) var(--enc-space-xs) var(--enc-space-2xs);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-bar);
	}
	a {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-3xs);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-3xs) var(--enc-space-2xs);
		border-radius: var(--enc-radius-sm);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-semibold);
		line-height: var(--enc-font-line-height-snug);
		text-align: center;
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}
	/* G-19 §9: no motion on press, the fill just changes. */
	a:active {
		background: var(--enc-color-surface-pressed);
	}
	a :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		flex: none;
	}
	a[aria-current='page'] {
		color: var(--enc-color-text-primary);
	}
	/* The current place's icon takes the night's accent (G-19 §3), no fill. */
	a[aria-current='page'] :global(svg) {
		color: var(--enc-phase-accent);
	}
	/* Tablet: the three places centred in a column 1.6 phones wide; the drawer, as wide, still covers them. */
	@media (width > 37.5em) {
		.tabbar {
			padding-inline: max(var(--enc-space-xs), (100% - 1.6 * var(--enc-size-phone)) / 2);
		}
	}
</style>
