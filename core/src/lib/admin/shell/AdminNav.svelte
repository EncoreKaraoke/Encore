<!-- ADM-SH-05: the laptop's left nav (≥ 60em), groups of one-line rows with their badges. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import { t } from '$lib/copy/en-admin';
	import type { Badge, NavRow } from '../pulse';
	import { GROUPS } from './nav';

	interface Props {
		current: NavRow | null;
		badges: Partial<Record<NavRow, Badge>>;
	}
	let { current, badges }: Props = $props();
	const s = t.admin.shell;
</script>

<nav class="nav" aria-label={s.navLabel} data-region="admin-nav">
	{#each GROUPS as g (g.id)}
		<!-- A label, not a heading: the nav comes before the page's h1, so six h2s here put the outline out of order. The
		  group gives a screen reader the grouping back. -->
		<div class="g" role="group" aria-labelledby="nav-g-{g.id}">
			<p class="gl" id="nav-g-{g.id}">{s.groups[g.id]}</p>
			{#each g.rows as row (row.id)}
				{@const badge = badges[row.id]}
				<a
					href={row.href === '/admin' ? resolve('/admin') : resolve('/admin/[...rest]', { rest: row.href.slice(7) })}
					aria-current={current === row.id ? 'page' : undefined}
					class:badged={!!badge}
				>
					<row.icon aria-hidden="true" />
					<span class="tx">{s.rows[row.id]}</span>
					{#if badge}<Tag variant={badge.level} label={badge.text} />{/if}
				</a>
			{/each}
		</div>
	{/each}
</nav>

<style>
	.nav {
		position: sticky;
		top: var(--enc-size-row);
		align-self: start;
		/* The column runs to the screen's foot whatever its rows (admin.css's `.nav` at ≥ 60em). */
		height: calc(100dvh - var(--enc-size-row));
		overflow-y: auto;
		padding: var(--enc-space-base) var(--enc-space-xs) var(--enc-space-2xl);
		background: var(--enc-color-surface-sunken);
		border-right: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* Set as the h2 it was: base.css's heading face, which a `p` doesn't get. */
	.gl {
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-sm) var(--enc-space-3xs);
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-tight);
		font-size: var(--enc-font-size-phone-min);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
	}
	.g:first-child .gl {
		padding-top: 0;
	}
	a {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-sm);
		border: var(--enc-border-hairline) solid transparent;
		border-radius: var(--enc-radius-sm);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: none;
	}
	a :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-text-secondary);
	}
	/* R4B-18: one line, an ellipsis before it wraps. */
	.tx {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* A row with a badge wraps instead (#3817): the badge is why the row is worth reading, and at 1280 it left
	   "Network and joining" as "Network and join…". */
	.badged .tx {
		white-space: normal;
		padding-block: var(--enc-space-3xs);
	}
	a:hover {
		background: var(--enc-color-surface-raised);
	}
	a[aria-current='page'] {
		background: var(--enc-color-surface-pressed);
		border-color: var(--enc-color-border-strong);
	}
	a[aria-current='page'] :global(svg) {
		color: var(--enc-color-accent-add);
	}
</style>
