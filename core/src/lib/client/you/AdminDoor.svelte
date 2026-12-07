<!-- G-36 §8's admin door: The box's admin as a sheet over the page that opened it (Help and the hub's The box row),
  on a shallow entry with no URL of its own (AR-32). Open the admin area is a full load of `/admin`, a separate bundle
  (AR-03). Its key is ADMIN_DOOR (admin-door.ts). -->

<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import { closeOverlay } from '$lib/client/shell/history.svelte';

	let { open }: { open: boolean } = $props();
	const h = t.you.help;
	const who = $derived(t.box.adminWho(party.room?.boxAdmin?.firstName));
</script>

<ResponsiveSheet
	open={open}
	title={h.adminLabel}
	size="auto"
	data-ui="enc"
	data-region="admin-door"
	onclose={closeOverlay}
	footer={doorFoot}
>
	<div class="door">
		<Host aria-hidden="true" />
		<h3>{h.adminFor(who)}</h3>
		<p>{h.adminBody}</p>
	</div>
	<details class="key">
		<summary>{h.keyQ}</summary>
		<ol>
			<li>{h.key1[0]}<b>{h.key1[1]}</b>{h.key1[2]}</li>
			<li>{h.key2[0]}<code>{h.key2[1]}</code>{h.key2[2]}</li>
			<li>{h.key3}</li>
		</ol>
	</details>
</ResponsiveSheet>

{#snippet doorFoot()}
	<!-- `/admin` is its own bundle (AR-03): a full load, never a client-side navigation. -->
	<Button variant="primary" size="action" block href="/admin" data-sveltekit-reload
		><Host aria-hidden="true" />{h.openAdmin}</Button
	>
	<Button variant="quiet" size="action" block onclick={closeOverlay}>{h.backToParty}</Button>
{/snippet}

<style>
	/* §3's door block: dashed in the cheer colour, the host icon large. */
	.door {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border: var(--enc-border-line) dashed var(--enc-color-accent-cheer);
		border-radius: var(--enc-radius-lg);
		background: var(--enc-color-surface-base);
	}
	.door :global(svg) {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		color: var(--enc-color-accent-cheer);
	}
	.door h3,
	.door p {
		margin: 0;
	}
	.door h3 {
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	.door p,
	.key ol {
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.how`: the summary's own padding makes the row, a sheet body's gap above it. */
	.key {
		margin-top: var(--enc-space-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-row);
		padding: 0 var(--enc-space-md);
	}
	/* A tap target at least `size.tap-min` tall (DS-05). */
	.key summary {
		box-sizing: border-box;
		min-height: var(--enc-size-tap-min);
		padding-block: var(--enc-space-sm);
		cursor: pointer;
		font-weight: var(--enc-font-weight-semibold);
	}
	.key summary::marker {
		color: var(--enc-color-accent-add);
	}
	.key ol {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: var(--enc-space-sm) 0 0;
		padding-left: var(--enc-space-lg);
	}
	.key code {
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
	}
</style>
