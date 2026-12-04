<!-- The Room settings area list (C-01 §4, C-04 §3.1): the groups of rows that open each Room settings page. In the
  shell's split view (`nav`) it is the left column, with Tonight's "Ready for tonight" first and the current area
  marked; a locked area reads "Locked" and still opens. shortcut: label and icon only; C-01 adds the Host row, the
  sheet rows, the helpers and the values. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import Bolt from '$lib/components/enc/icons/Bolt.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Guide from '$lib/components/enc/icons/Guide.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import { areaGroups, type AreaIcon } from './areas';

	interface Props {
		/** The current area's href (a child page passes its parent's, C-13 → /room/crates). */
		current: string;
		/** The split view's left column: adds Tonight and `aria-current`. */
		nav?: boolean;
	}
	let { current, nav = false }: Props = $props();

	const ICONS: Record<AreaIcon, Component> = {
		check: Check,
		queue: Queue,
		moon: Moon,
		people: People,
		host: Host,
		mic: Mic,
		bolt: Bolt,
		qr: Qr,
		guide: Guide,
		browse: Browse
	};
	const groups = $derived(areaGroups(nav));
	const locked = (control: string | null) =>
		control !== null && party.me?.capabilities[control as keyof typeof party.me.capabilities] === 'locked';
</script>

{#snippet list()}
	{#each groups as g (g.id)}
		<section class="group">
			<h3>{g.title}</h3>
			<ul>
				{#each g.areas as area (area.href)}
					{@const Icon = ICONS[area.icon]}
					{@const here = nav && area.href === current}
					<li>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- shortcut: the area pages are C-01 to C-14's routes, not built yet, so resolve() cannot type them. -->
						<a class="row" class:cur={here} href={area.href} aria-current={here ? 'page' : undefined}>
							<Icon aria-hidden="true" class="ic" />
							<span class="label">{area.label}</span>
							{#if locked(area.control)}
								<span class="tag"><Lock aria-hidden="true" />{t.room.shell.areaLocked}</span>
							{/if}
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
{/snippet}

{#if nav}
	<nav class="areas nav" aria-label={t.room.shell.areasNav} data-region="room-areas">
		<h2>{t.room.shell.areasTitle}</h2>
		{@render list()}
	</nav>
{:else}
	<div class="areas" data-region="room-hub-areas">{@render list()}</div>
{/if}

<style>
	.areas {
		display: grid;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	.nav {
		padding: var(--enc-space-md) var(--enc-space-base) var(--enc-space-xl);
	}
	h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
	}
	.group {
		display: grid;
		gap: var(--enc-space-xs);
	}
	h3 {
		margin: 0;
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-text-secondary);
	}
	ul {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		overflow: hidden;
	}
	li + li {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-2xs) var(--enc-space-md);
		color: var(--enc-color-text-primary);
		text-decoration: none;
	}
	.row :global(.ic) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-text-secondary);
	}
	.label {
		flex: 1;
		min-width: 0;
		font-weight: 600;
	}
	/* The current area (C-04 §3.1): pressed fill, the add accent on its icon, black-weight label. */
	.row.cur {
		background: var(--enc-color-surface-pressed);
	}
	.row.cur :global(.ic) {
		color: var(--enc-color-accent-add);
	}
	.row.cur .label {
		font-weight: var(--enc-font-weight-black);
	}
	.tag {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.tag :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		color: var(--enc-color-accent-cheer);
	}
</style>
