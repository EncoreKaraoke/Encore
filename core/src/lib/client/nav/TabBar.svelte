<!-- C1 TabBar (02 C1, G-19, C-NOW-05): the phone/tablet's three places, icon over label, under the pill. `current`
  comes from the base page (01 §2.1), never from an open sheet's URL. -->
<script lang="ts" module>
	export interface TabBarProps {
		current: 'discover' | 'playlists' | 'you' | null;
	}
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import User from '$lib/components/enc/icons/User.svelte';

	let { current }: TabBarProps = $props();

	const tabs = [
		{ id: 'discover', href: '/', label: t.nav.discover, Icon: Browse },
		{ id: 'playlists', href: '/playlists', label: t.nav.playlists, Icon: Heart },
		{ id: 'you', href: '/you', label: t.nav.you, Icon: User }
	] as const;
</script>

<nav class="tabbar" aria-label={t.nav.label}>
	{#each tabs as tab (tab.id)}
		<!-- shortcut: /playlists and /you aren't routes yet, so resolve() can't type them; use it once G-12 and G-29 land. -->
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
		<a href={tab.href} aria-current={current === tab.id ? 'page' : undefined}>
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
		line-height: var(--enc-font-line-height-tight);
		text-decoration: none;
	}
	a :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
	}
	a[aria-current='page'] {
		color: var(--enc-color-text-primary);
	}
	a[aria-current='page'] :global(svg) {
		color: var(--enc-color-accent-add);
	}
</style>
