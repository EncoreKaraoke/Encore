<!-- C1 TabBar (02 C1, G-19, C-NOW-05; ENC-NGSH-001): the three tabs Room · Search · You, icon over label, under the
  pill on phone and tablet. Wide
  (ENC-WIDE-001, WIDE.md) it is the rail on the left by CSS alone, so crossing a breakpoint keeps everything: from 80em
  the full rail with "Encore" and the party's name, 64–80em the icon rail. `current` comes from the base page (01 §2.1,
  `currentPlace`), never from an open sheet's URL. A tap closes a sheet or the drawer as it goes (`goToPlace`), and
  focus lands on the new page's heading. -->
<script lang="ts" module>
	import type { Place } from './place';

	export interface TabBarProps {
		current: Place | null;
		/** The party's name, the full rail's brand line; '' shows "Encore" alone. */
		party?: string;
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import Home from '$lib/components/enc/icons/Home.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import { goToPlace } from '$lib/client/shell/history.svelte';
	import { focusPageHeading } from '$lib/components/enc/page-heading';

	let { current, party = '' }: TabBarProps = $props();

	const tabs = [
		// ENC-NGSH-001 (AT-SH-01): Room · Search · You.
		{ id: 'room', href: resolve('/'), label: t.nav.room, Icon: Home },
		{ id: 'search', href: resolve('/search'), label: t.nav.search, Icon: Search },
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
	<p class="brand">
		<b>{t.nav.brand}</b>{#if party}<span>{party}</span>{/if}
	</p>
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
		container-type: inline-size;
	}
	/* A label wider than its third steps down to fit its cell whole ("Playl/ists", #5192); a no-op for the English
	   labels. A longer word (another language) still wraps inside its own column, never over the next one's (SC 1.4.10). */
	a span {
		font-size: min(1em, 22cqi);
		max-width: 100%;
		hyphens: auto;
		overflow-wrap: anywhere;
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
	.brand {
		display: none;
	}
	/* Tablet: the three places centred in a column 1.6 phones wide; the drawer, as wide, still covers them. */
	@media (width > 37.5em) {
		.tabbar {
			padding-inline: max(var(--enc-space-xs), (100% - 1.6 * var(--enc-size-phone)) / 2);
		}
	}
	/* Wide: the rail on the left, the page's full height (WIDE.md). Only in the (client) layout's dock, whose
	   `--enc-rail-w` it takes: a gallery's bars stay phone-sized at any window width. */
	@media (width >= 64em) {
		:global([data-region='nowbar']) .tabbar {
			position: fixed;
			inset-block: 0;
			left: 0;
			z-index: 1;
			width: var(--enc-rail-w);
			display: flex;
			flex-direction: column;
			align-items: stretch;
			gap: var(--enc-space-3xs);
			padding: var(--enc-space-lg) var(--enc-space-sm);
			border-top: 0;
			border-right: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
			overflow-y: auto;
		}
		:global([data-region='nowbar']) .brand {
			display: grid;
			gap: var(--enc-space-3xs);
			justify-items: start;
			margin: 0;
			padding: 0 var(--enc-space-md) var(--enc-space-xl);
		}
		.brand b {
			font-family: var(--enc-font-family-sign);
			font-weight: var(--enc-font-weight-black);
			font-size: var(--enc-font-size-phone-title);
			font-stretch: condensed;
			letter-spacing: var(--enc-font-tracking-display);
			line-height: var(--enc-font-line-height-tight);
			color: var(--enc-color-text-primary);
		}
		.brand span {
			font-size: var(--enc-font-size-phone-small);
			color: var(--enc-color-text-secondary);
		}
		:global([data-region='nowbar']) a {
			flex-direction: row;
			justify-content: flex-start;
			gap: var(--enc-space-sm);
			padding: var(--enc-space-2xs) var(--enc-space-md);
			border-radius: var(--enc-radius-pill);
			font-size: var(--enc-font-size-phone-label);
			text-align: left;
		}
		:global([data-region='nowbar']) a:hover {
			background: var(--enc-color-surface-base);
			color: var(--enc-color-text-primary);
		}
		:global([data-region='nowbar']) a[aria-current='page'] {
			background: var(--enc-color-surface-raised);
		}
	}
	/* 64–80em: the icon rail, icon over label, no brand (the strip names the party). */
	@media (width >= 64em) and (width < 80em) {
		:global([data-region='nowbar']) .tabbar {
			padding-inline: var(--enc-space-3xs);
		}
		:global([data-region='nowbar']) .brand {
			display: none;
		}
		:global([data-region='nowbar']) a {
			flex-direction: column;
			justify-content: center;
			gap: var(--enc-space-3xs);
			padding: var(--enc-space-2xs) 0;
			border-radius: var(--enc-radius-md);
			font-size: var(--enc-font-size-phone-min);
			text-align: center;
		}
	}
</style>
