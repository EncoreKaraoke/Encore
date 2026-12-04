<script lang="ts">
	// S-01 (02 C16, C-MOM-02): one in-flow plate with icon and word, never inside a sheet. "Your place is kept" only
	// once you're in the line, never on the join screens (R4C-07).
	import { t } from '$lib/copy';
	import Button from '$lib/components/ui/button/button.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import type { Connection } from '$lib/party/store.svelte';
	import type { BannerShow } from './useConnectionBanner.svelte';

	interface ConnectionBannerProps {
		connection: Connection;
		showFor: BannerShow;
		inLine: boolean;
		onretry: () => void;
	}

	let { connection, showFor, inLine, onretry }: ConnectionBannerProps = $props();
</script>

{#if showFor === 'offline'}
	<div class="plate warn" role="status" data-region="connection-banner" data-connection={connection}>
		<Wifi aria-hidden="true" />
		<p>
			<b>{t.nowbar.reconnecting}</b>
			{#if inLine}{t.state.conn.placeKept}{/if}
			{t.state.conn.wait}
		</p>
		<Button variant="quiet" size="tap" onclick={onretry}>{t.state.tryAgain}</Button>
	</div>
{:else if showFor === 'back'}
	<div class="plate ok" role="status" data-region="connection-banner">
		<Check aria-hidden="true" />
		<p><b>{t.state.conn.connected}</b></p>
	</div>
{/if}

<style>
	.plate {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		color: var(--enc-color-text-primary);
	}
	.warn {
		background: var(--enc-color-status-warn-plate);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
	}
	.ok {
		background: var(--enc-color-status-ok-plate);
		border: var(--enc-border-line) solid var(--enc-color-status-ok-fg);
	}
	.plate > :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		flex: none;
	}
	.warn > :global(svg) {
		color: var(--enc-color-status-warn-fg);
	}
	.ok > :global(svg) {
		color: var(--enc-color-status-ok-fg);
	}
	p {
		flex: 1 1 12em;
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
	}
</style>
