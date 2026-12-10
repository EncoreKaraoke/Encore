<!-- ADM-SH-21 (S-01 for admin): at the top of the page column, 3 s after the socket goes; "Connected again" for 2 s when it's
  back. No Try again: the channel redials on its own and admin changes are never queued (AR-23a). -->
<script lang="ts">
	import { t } from '$lib/copy/en-admin';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import { adminStore, type AdminStore } from '$lib/admin/store.svelte';

	let { store = adminStore }: { store?: AdminStore } = $props();
</script>

<!-- No live region here: the plate mounts with its words, so the admin layout's StatusLine reads them (#5253). -->
{#if store.banner === 'offline'}
	<div class="plate warn" data-region="admin-conn-banner" data-connection={store.connection}>
		<Wifi aria-hidden="true" />
		<p><b>{t.admin.conn.title}</b> {t.admin.conn.line}</p>
	</div>
{:else if store.banner === 'back'}
	<div class="plate ok" data-region="admin-conn-banner">
		<Check aria-hidden="true" />
		<p><b>{t.admin.conn.back}</b></p>
	</div>
{/if}

<style>
	.plate {
		display: flex;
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
		flex: 1 1 auto;
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
	}
</style>
