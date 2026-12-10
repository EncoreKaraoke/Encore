<script lang="ts">
	// S-01 (02 C16, C-MOM-02): one in-flow plate with icon and word, never inside a sheet. Lean (#3548): the word and
	// Try again alone, the same on Join and in the line.
	import { t } from '$lib/copy';
	import Button from '$lib/components/ui/button/button.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import { BACKOFF_MS } from '$lib/party/client';
	import { focusPageHeading } from '$lib/client/shell/focus';
	import type { Connection } from '$lib/party/store.svelte';
	import type { BannerShow } from './useConnectionBanner.svelte';

	interface ConnectionBannerProps {
		connection: Connection;
		showFor: BannerShow;
		onretry: () => void;
	}

	let { connection, showFor, onretry }: ConnectionBannerProps = $props();

	// S-01 §5, §11: Try again is busy for one backoff step, and taps meanwhile are ignored.
	let retrying = $state(false);
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	function retry() {
		if (retrying) return;
		retrying = true;
		onretry();
		retryTimer = setTimeout(() => (retrying = false), BACKOFF_MS[0]);
	}
	$effect(() => () => clearTimeout(retryTimer));

	// S-01 §6: focus on Try again when the plate goes moves to the column's heading, not to the page's top.
	// Removing the focused button blurs it with no relatedTarget, so only a move to another element clears this.
	let hadFocus = false;
	const focusIn = () => (hadFocus = true);
	const focusOut = (e: FocusEvent) => void (e.relatedTarget && (hadFocus = false));
	$effect(() => {
		if (showFor === 'offline') return;
		retrying = false;
		if (!hadFocus) return;
		hadFocus = false;
		if (document.activeElement && document.activeElement !== document.body) return;
		focusPageHeading();
	});
</script>

<!-- No live region here: the plate mounts with its words, so EncShell's StatusLine reads them (#5253). -->
{#if showFor === 'offline'}
	<div
		class="plate warn"
		data-region="conn-banner"
		data-connection={connection}
		onfocusin={focusIn}
		onfocusout={focusOut}
	>
		<Wifi aria-hidden="true" />
		<p><b>{t.nowbar.reconnecting}</b></p>
		<Button variant="quiet" size="mini" loading={retrying} onclick={retry}>{t.state.tryAgain}</Button>
	</div>
{:else if showFor === 'back'}
	<div class="plate ok" data-region="conn-banner">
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
		container-type: inline-size;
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
		margin-top: var(--enc-space-3xs);
	}
	.warn > :global(svg) {
		color: var(--enc-color-status-warn-fg);
	}
	.ok > :global(svg) {
		color: var(--enc-color-status-ok-fg);
	}
	/* The prototype's `.warnplate.conn`: the words in the body size, beside Try again. One word ("Reconnecting…") that
	   can't wrap, so it steps down to fit the plate rather than run past it (320 at 200 %, #5223); the body size up to
	   130 %. */
	p {
		flex: 1;
		margin: 0;
		font-size: min(var(--enc-font-size-phone-body), 12cqi);
		line-height: var(--enc-font-line-height-body);
	}
</style>
