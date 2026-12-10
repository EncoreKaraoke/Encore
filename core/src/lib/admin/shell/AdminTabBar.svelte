<!-- ADM-SH-06: the phone's four tabs (< 60em), icon over label; a warn dot says its words to a screen reader. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import type { Tab } from '../pulse';
	import { TABS } from './nav';

	interface Props {
		current: Tab | null;
		dots: Partial<Record<Exclude<Tab, 'status'>, string>>;
	}
	let { current, dots }: Props = $props();
	const s = t.admin.shell;
</script>

<nav class="tabbar" aria-label={s.tabsLabel} data-region="admin-tabs">
	{#each TABS as tab (tab.id)}
		{@const dot = tab.id === 'status' ? undefined : dots[tab.id]}
		<a
			href={tab.href === '/admin' ? resolve('/admin') : resolve('/admin/[...rest]', { rest: tab.href.slice(7) })}
			aria-current={current === tab.id ? 'page' : undefined}
		>
			<tab.icon aria-hidden="true" />
			<span class="label">{s.tabs[tab.id]}</span>
			{#if dot}<span class="dot" aria-hidden="true"></span><span class="vh">{dot}</span>{/if}
		</a>
	{/each}
</nav>

<style>
	.tabbar {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		padding: var(--enc-space-3xs) var(--enc-space-2xs) calc(var(--enc-space-2xs) + env(safe-area-inset-bottom));
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-bar);
	}
	a {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-3xs);
		min-width: 0;
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-3xs) 0;
		border-radius: var(--enc-radius-sm);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-semibold);
		line-height: var(--enc-font-line-height-snug);
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}
	a:active {
		background: var(--enc-color-surface-pressed);
	}
	a :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		flex: none;
	}
	.label {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	a[aria-current='page'] {
		color: var(--enc-color-text-primary);
	}
	a[aria-current='page'] :global(svg) {
		color: var(--enc-color-accent-add);
	}
	.dot {
		position: absolute;
		top: var(--enc-space-2xs);
		left: calc(50% + var(--enc-space-xs));
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		border-radius: 50%;
		background: var(--enc-color-status-warn-fg);
		box-shadow: 0 0 0 var(--enc-border-tube) var(--enc-color-surface-bar);
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
